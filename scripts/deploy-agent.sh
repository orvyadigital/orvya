#!/usr/bin/env bash
# Agente de troca de versão do Orvya (roda no SERVIDOR, como root, disparado pelo systemd: orvya-deploy.path).
# O Super Admin › Orvya › Sistema › Alterar versão grava storage/host-bridge/deploy/requests/<id>.version (+ <id>.changelog.md).
# Este script copia o banco e a versão no ar para o AWS S3 e confere as cópias (sem elas, não publica), monta as imagens
# do último commit pelo scripts/montar.sh (ou usa as que ele já montou), troca APP_VERSION no .env, recria TODOS os
# contêineres (o serviço setup aplica as migrations a cada subida) e devolve a situação e o log em
# storage/host-bridge/deploy/status/<id>.{status,log}. Em falha depois da troca, volta à versão anterior, cujas imagens
# ainda estão no servidor. Concluída a troca, ficam só as imagens da versão nova: a anterior está no S3
# (scripts/backup/orvya-copia.sh) e volta de lá (docs/publicacao.md). Sai também o cache de build antigo do Docker.
# Depois da publicação, as notas do pedido são registradas no CHANGELOG.md.
# Se ele for encerrado no meio (limite de tempo, falta de memória, máquina reiniciada), o systemd o chama de novo, e ele fecha
# o pedido: desfaz a troca que não terminou ou conclui a que já estava no ar.
#
# O docker compose usa COMPOSE_FILE e COMPOSE_PROFILES do .env, como na instalação.
# Variáveis: DEPLOY_DRY_RUN=1 (não executa o docker), HEALTH_URL (padrão http://127.0.0.1:<APP_PORT>/api/v1/readyz),
# BUILD_CACHE_KEEP (padrão 15GB: o cache de build do Docker que fica; o da montagem é à parte, no volume montagem-buildkit).
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="$ROOT/storage/host-bridge/deploy"
REQ="$DIR/requests"
ST="$DIR/status"
DONE="$DIR/done"
DRY="${DEPLOY_DRY_RUN:-0}"
BUILD_CACHE_KEEP="${BUILD_CACHE_KEEP:-15GB}"
SEMVER='^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$'

mkdir -p "$REQ"
# A pasta dos pedidos é da aplicação: um link simbólico ali faria este script, que é root, ler ou gravar em qualquer arquivo.
# Situação, log e pedidos atendidos ficam em pastas só do root, e o pedido é levado para lá (o próprio link, nunca o destino
# dele) antes de ser aberto.
for own in "$ST" "$DONE"; do
    [[ -L "$own" ]] && { echo "Pasta inesperada: $own é um link."; exit 1; }
    mkdir -p "$own"
    # O que a aplicação deixou ali quando a pasta ainda era dela: só arquivo comum fica.
    [[ "$(stat -c %u "$own")" == "$(id -u)" ]] || { chown "$(id -u):$(id -g)" "$own"; find "$own" -mindepth 1 ! -type f -delete; }
    chmod go-w "$own"
done
take() { # take <pedido>: leva à pasta do root e diz se é um arquivo comum
    mv -fT -- "$1" "$DONE/$(basename "$1")" 2>/dev/null || { rm -rf -- "$1"; return 1; }
    [[ -f "$DONE/$(basename "$1")" && ! -L "$DONE/$(basename "$1")" ]] || { rm -rf -- "${DONE:?}/$(basename "$1")"; return 1; }
}
exec 9>"$DIR/.lock"
# Com uma execução manual em curso, espera a vez: se saísse, a marca do pedido dela faria o systemd chamar este sem parar.
flock 9 || exit 1
cd "$ROOT" || exit 1

env_get() { sed -n "s/^$1=//p" .env 2>/dev/null | tail -1; }
APP_PORT="$(env_get APP_PORT)"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:${APP_PORT:-8088}/api/v1/readyz}"

step() { printf '\n[%s] ==> %s\n' "$(date '+%H:%M:%S')" "$*"; }
run() {
    printf '$ %s\n' "$*"
    if [[ "$DRY" == "1" ]]; then return 0; fi
    "$@"
}

set_env() { # set_env CHAVE valor (no .env, lido pela interpolação do docker compose)
    if grep -q "^$1=" .env 2>/dev/null; then
        sed -i "s|^$1=.*|$1=$2|" .env
    else
        printf '%s=%s\n' "$1" "$2" >> .env
    fi
}

# Enquanto o pedido é atendido, done/<id>.running guarda a etapa e a versão de antes. O orvya-deploy.path observa essa marca:
# é por ela que o systemd chama de novo o agente encerrado no meio, e por ela que ele sabe para onde voltar.
mark() { # mark <recebido|trocando|trocada>
    printf '%s %s %s\n' "$1" "$PREV" "$PREV_SHA" > "$DONE/$id.mark" && sync "$DONE/$id.mark" && mv -f "$DONE/$id.mark" "$DONE/$id.running"
}
finish() { # finish <success|failed>
    echo "$1" > "$ST/$id.status" && sync "$ST/$id.status"
    rm -f -- "${DONE:?}/${id:?}.running"
}

wait_healthy() {
    [[ "$DRY" == "1" ]] && { echo "(simulação) $HEALTH_URL"; return 0; }
    for _ in $(seq 1 90); do
        # Com prazo em cada tentativa: o aplicativo que aceita a conexão e não responde não pode segurar a volta.
        if curl -fsS --max-time 10 -o /dev/null "$HEALTH_URL"; then echo "OK: $HEALTH_URL"; return 0; fi
        sleep 2
    done
    echo "O aplicativo não respondeu em $HEALTH_URL"
    return 1
}

# Para os workers (Horizon) e o agendador da versão em uso antes de recriar os contêineres. Sem isso, os jobs seguem
# rodando enquanto o PostgreSQL é recriado (falha de DNS "postgres") e enquanto o setup aplica migrations e o rls.sql
# (ALTER TABLE em todas as tabelas, com deadlock contra as transações dos jobs). O Horizon termina os jobs em
# andamento dentro do stop_grace_period; o "up -d" seguinte os sobe de novo só depois do setup concluído.
stop_workers() {
    run docker compose stop horizon scheduler || true
}

deploy() { # deploy <versão>
    local version="$1" sha
    step "Versão $PREV -> $version"
    sha="$(git -c safe.directory='*' rev-parse --short HEAD 2>/dev/null || true)"
    if [[ -n "$PREV_SHA" ]] && ! git -c safe.directory='*' merge-base --is-ancestor "$PREV_SHA" HEAD 2>/dev/null; then
        echo "O commit ${sha:-desconhecido} não contém o que está no ar ($PREV_SHA)."
        return 1
    fi

    # Sem a cópia do banco e a da versão no ar conferidas no S3, nada é publicado.
    step "Copiando o banco e a configuração para o S3"
    run systemctl start orvya-php-backup.service || { echo "Backup não concluído: journalctl -u orvya-php-backup.service"; return 1; }
    step "Copiando a versão $PREV para o S3"
    run scripts/backup/orvya-copia.sh versao "$PREV" || return 1

    step "Montando as imagens do Orvya $version"
    if [[ "$DRY" == "1" ]] || ! scripts/montar.sh "$version" --pronta; then
        run env MONTAGEM_PELO_AGENTE=1 scripts/montar.sh "$version" --montar || return 1
    fi

    step "Atualizando imagens externas (PostgreSQL, Redis, MinIO, Mailpit...)"
    run docker compose pull --ignore-buildable --ignore-pull-failures || true

    mark trocando || return 1
    SWAPPED=1
    set_env APP_VERSION "$version"
    [[ -n "$sha" ]] && set_env GIT_SHA "$sha"
    step "Parando a fila e o agendador da versão $PREV"
    stop_workers

    step "Recriando todos os contêineres com a versão $version (migrations no serviço setup)"
    run docker compose up -d --no-build --remove-orphans || return 1

    step "Aguardando o aplicativo responder"
    wait_healthy || return 1

    step "Contêineres"
    [[ "$DRY" == "1" ]] || docker compose ps --format 'table {{.Name}}\t{{.Image}}\t{{.Status}}' || true
    return 0
}

rollback() {
    # Falhou antes da troca (cópia, montagem ou conferência): a versão no ar nem foi tocada.
    if [[ "$SWAPPED" == "0" ]]; then step "Falhou antes da troca: a $PREV continua no ar"; return 0; fi
    step "Falhou — voltando para $PREV"
    set_env APP_VERSION "$PREV"
    [[ -n "$PREV_SHA" ]] && set_env GIT_SHA "$PREV_SHA"
    stop_workers
    run docker compose up -d --no-build --remove-orphans || true
    wait_healthy || true
}

# Depois de uma troca concluída ficam só as imagens da versão no ar: a anterior já foi conferida no S3 antes da troca.
# Uma versão que não está lá (montada e nunca publicada, ou antiga) é mantida, com aviso, assim como a que algum
# contêiner ainda usa. Saem também as camadas sem marcação e o cache de build antigo. Nunca falha a troca.
prune_old_versions() { # prune_old_versions <versão no ar> <versão anterior>
    local current="$1" previous="$2" used ref tag
    if [[ "$DRY" == "1" ]]; then echo "(simulação) sairiam as imagens da $previous, já no S3; ficaria só a $current"; return 0; fi
    step "Removendo as imagens da versão $previous, já conferida no S3"
    used="$(docker ps -a --format '{{.Image}}' 2>/dev/null | sort -u)"
    for ref in $(docker images --format '{{.Repository}}:{{.Tag}}' 2>/dev/null | grep '^orvya-php/' | grep -v ':<none>$'); do
        tag="${ref##*:}"
        [[ "$tag" == "$current" ]] && continue
        if [[ "$tag" != "$previous" ]]; then echo "Mantida, sem cópia feita nesta troca: $ref"; continue; fi
        if grep -qxF "$ref" <<< "$used"; then echo "Em uso por um contêiner, mantida: $ref"; continue; fi
        run docker image rm "$ref" || true
    done
    run docker image prune -f || true
    step "Removendo o cache de build antigo do Docker (fica o mais recente, até $BUILD_CACHE_KEEP)"
    run docker builder prune -af --keep-storage "$BUILD_CACHE_KEEP" || true
    return 0
}

write_changelog() { # write_changelog <arquivo-da-entrada> <versão>
    local entry="$1" version="$2" tmp
    tmp="$(mktemp .CHANGELOG.md.XXXXXX)" || return 1
    {
        printf '# Histórico de versões\n\n'
        awk 'NF { for (; blanks > 0; blanks--) print ""; print; next } { blanks++ }' "$entry"
        if [[ -f CHANGELOG.md ]]; then
            awk -v heading="## [$version]" '
                NR == 1 && $0 == "# Histórico de versões" { next }
                /^## \[/ { skip = index($0, heading) == 1 }
                !skip && (printed || NF) {
                    if (!printed++) print ""
                    print
                }
            ' CHANGELOG.md
        fi
    } > "$tmp" || { rm -f "$tmp"; return 1; }
    if cmp -s "$tmp" CHANGELOG.md; then
        rm -f "$tmp"
        return 0
    fi
    chmod 644 "$tmp" && mv -f "$tmp" CHANGELOG.md
}

conclude() { # a versão nova respondeu: registra as notas e tira a anterior do servidor. Pode ser repetido.
    mark trocada
    if [[ -f "$DONE/$id.changelog.md" ]] && ! write_changelog "$DONE/$id.changelog.md" "$version"; then
        echo "Não foi possível registrar as notas no CHANGELOG.md."
    fi
    prune_old_versions "$version" "$PREV" || true
    step "Concluído: versão $version no ar"
}

# A versão nova já está inteira no ar: o agente parou só no fim, ou alguém terminou a troca à mão. Numa máquina que acabou de
# ligar, os contêineres ainda estão subindo, e o que depende de outro pode cair e voltar: por isso as esperas.
swap_done() {
    local service
    [[ "$DRY" != "1" && "$(env_get APP_VERSION)" == "$version" ]] || return 1
    for service in app nginx horizon scheduler; do
        [[ "$(docker compose ps -a --format '{{.Image}}' "$service" 2>/dev/null)" == *":$version" ]] || return 1
        for _ in $(seq 1 18); do
            [[ -z "$(docker compose ps --status running -q "$service" 2>/dev/null)" ]] || continue 2
            sleep 5
        done
        return 1
    done
    wait_healthy
}

# Fecha o pedido de um agente encerrado no meio. Devolve 0 se a versão nova ficou no ar.
resume() {
    local stage current
    touch "$ST/$id.status" # o painel conta daqui o tempo sem notícia do agente
    step "O agente foi encerrado no meio deste pedido"
    read -r stage PREV PREV_SHA < "$DONE/$id.running"
    version="$(tr -d '[:space:]' < "$DONE/$id.version")"
    current="$(env_get APP_VERSION)"
    # A volta grava no .env o que está na marca: só serve o que tem cara de versão e de commit.
    if [[ ! "$version" =~ $SEMVER || ! "$PREV" =~ ^[A-Za-z0-9._-]+$ || ! "$PREV_SHA" =~ ^[A-Za-z0-9._/-]*$ ]]; then
        echo "A marca do pedido não pôde ser lida: nada foi desfeito."
        return 1
    fi
    if [[ "$stage" == trocada ]] || { [[ "$stage" == trocando ]] && swap_done; }; then conclude; return 0; fi
    if [[ "$stage" == trocando && "$current" != "$version" && "$current" != "$PREV" ]]; then
        echo "O .env já está em outra versão ($current): nada foi desfeito."
        return 1
    fi
    [[ "$stage" != trocando ]] || SWAPPED=1
    rollback
    return 1
}

shopt -s nullglob
for stale in "$DONE"/*.running; do
    id="$(basename "$stale" .running)"
    SWAPPED=0
    # Só a situação final dispensa fechar o pedido: numa queda de energia, ela pode voltar vazia.
    if [[ ! "$id" =~ ^[a-z0-9]{8,40}$ || "$(cat "$ST/$id.status" 2>/dev/null)" =~ ^(success|failed)$ ]]; then
        rm -f -- "${stale:?}"
    elif resume >> "$ST/$id.log" 2>&1; then finish success
    else finish failed; fi
done

for req in "$REQ"/*.version; do
    id="$(basename "$req" .version)"
    entry="$REQ/$id.changelog.md"
    log="$ST/$id.log"
    status="$ST/$id.status"
    if [[ ! "$id" =~ ^[a-z0-9]{8,40}$ ]]; then rm -rf -- "$req"; continue; fi
    # A situação vem antes: sem ela e sem o pedido na pasta, o painel daria a mudança por perdida.
    echo running > "$status"
    chmod 644 "$status"
    take "$req" || { echo failed > "$status"; continue; }
    req="$DONE/$id.version"
    if [[ -e "$entry" || -L "$entry" ]]; then take "$entry"; fi
    entry="$DONE/$id.changelog.md"

    version="$(tr -d '[:space:]' < "$req")"
    : > "$log"
    chmod 644 "$log"
    PREV="$(env_get APP_VERSION)"; PREV="${PREV:-2.0.0}"
    PREV_SHA="$(env_get GIT_SHA)"
    SWAPPED=0
    mark recebido

    if [[ ! "$version" =~ $SEMVER ]]; then
        echo "Versão inválida: $version" >> "$log"
        finish failed
    elif deploy "$version" >> "$log" 2>&1; then
        conclude >> "$log" 2>&1
        finish success
    else
        rollback >> "$log" 2>&1
        finish failed
    fi
done
exit 0
