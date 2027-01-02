#!/usr/bin/env bash
# Agente de configuração do servidor do Orvya (roda no SERVIDOR, como root, disparado pelo systemd: orvya-host.path).
# O Super Admin › Geral › Servidor grava storage/host-bridge/host/requests/<id>.req com:
#   op=hostname  value=<nome ou FQDN>
#   op=dns       value=<servidor1> [servidor2 ...]
# Este script valida de novo (não confia no app), aplica, e devolve status/log em storage/host-bridge/host/status/<id>.{status,log}.
# Após cada execução grava storage/host-bridge/host/state (nome do host, FQDN e DNS atuais), lido pelo painel.
# Se ele for encerrado no meio, o systemd o chama de novo, e ele desfaz a mudança que não terminou, a não ser que alguém já
# tenha acertado o servidor à mão.
#
# Somente essas duas operações existem; nada do pedido é executado como comando.
# Variáveis (testes): HOST_AGENT_DRY_RUN=1 (não executa hostname/netplan/resolvectl), HOST_AGENT_ETC (padrão /etc).
# Uso manual: scripts/host-agent.sh            processa pedidos pendentes
#             scripts/host-agent.sh --state    só atualiza o arquivo de estado
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIR="$ROOT/storage/host-bridge/host"
REQ="$DIR/requests"
ST="$DIR/status"
DONE="$DIR/done"
BK="$DIR/backup"
ETC="${HOST_AGENT_ETC:-/etc}"
DRY="${HOST_AGENT_DRY_RUN:-0}"

mkdir -p "$REQ" "$BK"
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

step() { printf '[%s] %s\n' "$(date '+%H:%M:%S')" "$*"; }
run() {
    printf '$ %s\n' "$*"
    if [[ "$DRY" == "1" ]]; then return 0; fi
    "$@"
}
# Reescreve o arquivo no MESMO inode (os containers montam /etc/hostname e /etc/hosts; um rename deixaria a montagem desatualizada).
write_in_place() { # write_in_place <destino> <origem>
    cat "$2" > "$1"
}

# Enquanto o pedido é atendido, done/<id>.running guarda a etapa. O orvya-host.path observa essa marca: é por ela que o systemd
# chama de novo o agente encerrado no meio. O sync -f leva ao disco também a cópia local, de onde a mudança é desfeita.
mark() { # mark <recebido|aplicando>
    echo "$1" > "$DONE/$ID.mark" && sync -f "$DONE/$ID.mark" && mv -f "$DONE/$ID.mark" "$DONE/$ID.running"
}
finish() { # finish <success|failed>
    echo "$1" > "$ST/$ID.status" && sync "$ST/$ID.status"
    rm -rf -- "${BK:?}/${ID:?}"
    rm -f -- "${DONE:?}/${ID:?}.running"
}

iface() { # interface da rota padrão (ex.: eth0)
    if [[ "$DRY" == "1" ]]; then echo "${HOST_AGENT_IFACE:-eth0}"; return; fi
    ip -o route show default 2>/dev/null | awk '{print $5; exit}'
}

current_dns() {
    if [[ "$DRY" == "1" ]]; then cat "$DIR/.dry-dns" 2>/dev/null; return; fi
    local i; i="$(iface)"
    [[ -n "$i" ]] && resolvectl dns "$i" 2>/dev/null | sed -E 's/^[^:]*:[[:space:]]*//'
}

write_state() {
    local short fqdn tmp
    short="$(tr -d '[:space:]' < "$ETC/hostname" 2>/dev/null)"
    # nome com domínio que começa pelo hostname atual (o /etc/hosts pode ter linhas 127.0.1.1 antigas, ex.: ubuntu-24.localhost)
    fqdn="$(awk -v s="$short" '$1=="127.0.1.1" { for (i = 2; i <= NF; i++) if (index($i, s ".") == 1) { print $i; exit } }' "$ETC/hosts" 2>/dev/null)"
    tmp="$(mktemp)"
    {
        printf 'hostname=%s\n' "$short"
        printf 'fqdn=%s\n' "${fqdn:-$short}"
        printf 'dns=%s\n' "$(current_dns | tr -s '[:space:]' ' ' | sed 's/ $//')"
        printf 'updated_at=%s\n' "$(date -Iseconds)"
    } > "$tmp"
    chmod 644 "$tmp"
    mv -f "$tmp" "$DIR/state"
}

valid_hostname() { # RFC 1123: rótulos de 1-63 [a-z0-9-], sem hífen nas pontas; total até 253
    local h="$1"
    [[ ${#h} -ge 1 && ${#h} -le 253 ]] || return 1
    [[ "$h" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$ ]]
}

# Servidores DNS: 1 a 4 IPs válidos, sem loopback/multicast/não especificado (quebrariam a resolução).
valid_dns() {
    [[ $# -ge 1 && $# -le 4 ]] || return 1
    python3 - "$@" <<'PY'
import ipaddress, sys
try:
    for a in sys.argv[1:]:
        ip = ipaddress.ip_address(a)
        if ip.is_loopback or ip.is_multicast or ip.is_unspecified or ip.is_link_local:
            sys.exit(1)
except ValueError:
    sys.exit(1)
PY
}

# A cópia de antes da mudança vai para o S3 e é conferida lá; a local serve só para desfazer uma falha e sai no fim.
copy_to_s3() {
    run "$ROOT/scripts/backup/orvya-copia.sh" enviar "host-$ID" "$BK/$ID" || { echo "Sem a cópia no S3, a mudança não foi feita."; return 1; }
    mark aplicando
}

op_hostname() { # op_hostname <fqdn-ou-nome>
    local fqdn="${1,,}" short tmp
    valid_hostname "$fqdn" || { echo "Nome do host inválido: $1"; return 1; }
    short="${fqdn%%.*}"

    step "Impedindo o cloud-init de restaurar o nome antigo no próximo boot"
    mkdir -p "$ETC/cloud/cloud.cfg.d"
    printf '# Gerado pelo Orvya (Super Admin › Geral › Servidor)\npreserve_hostname: true\nmanage_etc_hosts: false\n' > "$ETC/cloud/cloud.cfg.d/99-orvya-hostname.cfg"

    step "Backup de $ETC/hostname e $ETC/hosts em $BK/$ID/"
    mkdir -p "$BK/$ID"
    cp -a "$ETC/hostname" "$ETC/hosts" "$BK/$ID/" 2>/dev/null || true
    copy_to_s3 || return 1

    step "Gravando $ETC/hostname: $short"
    tmp="$(mktemp)"; printf '%s\n' "$short" > "$tmp"; write_in_place "$ETC/hostname" "$tmp"; rm -f "$tmp"

    step "Atualizando $ETC/hosts (127.0.1.1)"
    tmp="$(mktemp)"
    grep -vE '^[[:space:]]*127\.0\.1\.1[[:space:]]' "$ETC/hosts" > "$tmp" || true
    if [[ "$fqdn" == "$short" ]]; then printf '127.0.1.1\t%s\n' "$short" >> "$tmp"; else printf '127.0.1.1\t%s\t%s\n' "$fqdn" "$short" >> "$tmp"; fi
    write_in_place "$ETC/hosts" "$tmp"; rm -f "$tmp"

    step "Aplicando o nome no sistema em execução"
    run hostname "$short" || return 1
    echo "Nome do host agora: $fqdn"
}

op_dns() { # op_dns <servidor>...
    local servers=("$@") i csv
    valid_dns "${servers[@]}" || { echo "Servidores DNS inválidos: ${servers[*]}"; return 1; }
    i="$(iface)"
    [[ -n "$i" ]] || { echo "Interface da rota padrão não encontrada."; return 1; }
    csv="$(IFS=,; echo "${servers[*]}")"

    step "Impedindo o cloud-init de regravar a rede no próximo boot"
    mkdir -p "$ETC/cloud/cloud.cfg.d"
    printf '# Gerado pelo Orvya (Super Admin › Geral › Servidor)\nnetwork: {config: disabled}\n' > "$ETC/cloud/cloud.cfg.d/99-orvya-network.cfg"

    step "Backup de $ETC/netplan em $BK/$ID/netplan"
    mkdir -p "$BK/$ID"
    cp -a "$ETC/netplan" "$BK/$ID/netplan"
    copy_to_s3 || return 1

    if [[ "$DRY" == "1" ]]; then
        printf '%s\n' "${servers[*]}" > "$DIR/.dry-dns"
        echo "(simulação) netplan set ethernets.$i.nameservers.addresses=[$csv]"
        return 0
    fi
    if [[ "$(netplan get "ethernets.$i" 2>/dev/null)" == "null" || -z "$(netplan get "ethernets.$i" 2>/dev/null)" ]]; then
        echo "A interface $i não está no netplan; nada foi alterado."
        return 1
    fi
    step "Gravando DNS de $i: ${servers[*]}"
    run netplan set "ethernets.$i.nameservers.addresses=[$csv]" || return 1
    run netplan generate || { restore_netplan; return 1; }
    step "Aplicando a rede"
    run netplan apply || { restore_netplan; return 1; }

    step "Testando a resolução de nomes"
    sleep 2
    if ! timeout 20 resolvectl query --cache=no --legend=no example.com > /dev/null 2>&1; then
        echo "A resolução falhou com os novos servidores."
        restore_netplan
        return 1
    fi
    echo "DNS agora: $(current_dns)"
    echo "Os containers passam a usar o novo DNS quando forem recriados (por exemplo, na próxima troca de versão)."
}

restore_netplan() {
    step "Restaurando o netplan anterior"
    rm -rf "${ETC:?}/netplan"
    cp -a "$BK/$ID/netplan" "$ETC/netplan"
    run timeout 60 netplan apply || true
}

# O systemd dá 5 minutos ao agente: o que mudou na rede ou no nome do servidor mais tarde que isso foi acertado à mão.
changed_since() {
    local limit files=("$ETC/hostname" "$ETC/hosts")
    limit=$(($(stat -c %Y "$DONE/$ID.running") + 300))
    [[ ! -d "$BK/$ID/netplan" ]] || files=("$ETC/netplan")
    [[ -n "$(find "${files[@]}" -newerct "@$limit" 2>/dev/null)" ]]
}

undo() { # a mudança começou e ninguém conferiu o resultado: volta ao que a cópia local guarda
    local file
    if [[ -d "$BK/$ID/netplan" ]]; then restore_netplan; return; fi
    step "Restaurando o nome do host anterior"
    for file in hostname hosts; do
        if [[ -s "$BK/$ID/$file" ]]; then write_in_place "$ETC/$file" "$BK/$ID/$file"; fi
    done
    run hostname "$(tr -d '[:space:]' < "$ETC/hostname")" || true
}

if [[ "${1:-}" == "--state" ]]; then write_state; exit 0; fi

shopt -s nullglob
for stale in "$DONE"/*.running; do
    ID="$(basename "$stale" .running)"
    [[ "$ID" =~ ^[0-9]{1,20}$ ]] || { rm -f -- "${stale:?}"; continue; }
    result="$(cat "$ST/$ID.status" 2>/dev/null)"
    if [[ "$result" =~ ^(success|failed)$ ]]; then finish "$result"; continue; fi # só faltava a limpeza
    {
        step "O agente foi encerrado no meio deste pedido."
        if [[ "$(cat "$stale")" == aplicando ]] && changed_since; then
            step "Falhou; o servidor foi alterado depois deste pedido, e nada foi desfeito."
        else
            # A marca é renovada antes: se a volta também for interrompida, a próxima chamada não a toma por acerto à mão.
            if [[ "$(cat "$stale")" == aplicando ]]; then mark aplicando; undo; fi
            step "Falhou; o servidor ficou como antes."
        fi
    } >> "$ST/$ID.log" 2>&1
    finish failed
done

for req in "$REQ"/*.req; do
    ID="$(basename "$req" .req)"
    log="$ST/$ID.log"
    status="$ST/$ID.status"
    if [[ ! "$ID" =~ ^[0-9]{1,20}$ ]]; then rm -rf -- "$req"; continue; fi
    # A situação vem antes: sem ela e sem o pedido na pasta, o painel daria a mudança por perdida.
    echo running > "$status"
    chmod 644 "$status"
    take "$req" || { echo failed > "$status"; continue; }
    req="$DONE/$ID.req"
    mark recebido

    op="$(sed -n 's/^op=//p' "$req" | head -1)"
    value="$(sed -n 's/^value=//p' "$req" | head -1)"
    : > "$log"
    chmod 644 "$log"

    case "$op" in
        hostname)
            read -r -a args <<< "$value"
            if [[ ${#args[@]} -eq 1 ]]; then op_hostname "${args[0]}" >> "$log" 2>&1; rc=$?; else echo "Nome do host inválido: $value" >> "$log"; rc=1; fi
            ;;
        dns) read -r -a args <<< "$value"; op_dns "${args[@]}" >> "$log" 2>&1; rc=$? ;;
        *) echo "Operação desconhecida: $op" >> "$log"; rc=1 ;;
    esac
    if [[ ${rc:-1} -eq 0 ]]; then step "Concluído." >> "$log"; finish success; else step "Falhou; nada mais foi alterado." >> "$log"; finish failed; fi
done
write_state
exit 0
