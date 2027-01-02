#!/usr/bin/env bash
# Monta neste servidor as imagens de uma versão do Orvya, a partir do último commit da main local. Nunca publica.
#   scripts/montar.sh 3.3.0             só confere e diz o que faria
#   scripts/montar.sh 3.3.0 --montar    monta
#   scripts/montar.sh 3.3.0 --pronta    sai com 0 se as imagens da versão já servem ao commit (usado na publicação)
#
# - Só o que está no commit entra: o código sai do git para uma pasta temporária, apagada no fim.
# - A montagem roda num contêiner do BuildKit com limite de memória e de processador, e é a primeira a ser encerrada se
#   faltar memória. Um vigia a interrompe se a memória livre da máquina ficar baixa.
# - A imagem que não mudou desde a versão no ar é reaproveitada, desde que também tenha saído deste roteiro. As que abrem página
#   ou arquivo de fora (court-browser, engine, backend e reviewer) só até MONTAGEM_PACOTES_DIAS: depois disso são refeitas sem o
#   cache, para trazer o Chromium, o LibreOffice e o leitor de PDF atuais. Se não der para baixá-los, seguem os de antes, com aviso.
# - Uma tarefa pesada por vez, contando as do ODSign, que divide a máquina: a trava é a mesma.
# Limites, por variável: MONTAGEM_MEM_MB, MONTAGEM_CPUS, MONTAGEM_FOLGA_MB (o que deve sobrar livre além do limite),
# MONTAGEM_MINIMO_MB (abaixo disso o vigia interrompe), MONTAGEM_DISCO_GB, MONTAGEM_CACHE_GB e MONTAGEM_PACOTES_DIAS.
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 1
MEM_MB=${MONTAGEM_MEM_MB:-3072}; CPUS=${MONTAGEM_CPUS:-2}; FOLGA_MB=${MONTAGEM_FOLGA_MB:-2500}
MINIMO_MB=${MONTAGEM_MINIMO_MB:-1200}; DISCO_GB=${MONTAGEM_DISCO_GB:-25}; CACHE_GB=${MONTAGEM_CACHE_GB:-10}
PACOTES_DIAS=${MONTAGEM_PACOTES_DIAS:-30}
BUILDKIT='moby/buildkit:v0.27.1@sha256:1e110c71d389d6d24f67b9438e2f7b8da749a6ff407b22a1631e025c95599368'
BOX=montagem-orvya
LABEL=net.orvya.commit
VERSION=${1:-}; MODE=${2:-conferir}

SERVICES=(postgres realtime court-browser engine web backend reviewer)
declare -A FILE=([postgres]=postgres [realtime]=realtime [court-browser]=court-browser [engine]=engine [web]=web [backend]=backend [reviewer]=backend)
declare -A STAGE=([backend]=runtime [reviewer]=reviewer)
# O que cada Dockerfile copia: sem mudança aqui, a imagem é a mesma.
declare -A INPUTS=(
  [postgres]='' [realtime]='services/realtime' [court-browser]='services/court-browser'
  [engine]='services/engine frontend/packages/tokens frontend/packages/shared frontend/tsconfig.base.json'
  [web]='frontend infra/nginx' [backend]='backend infra/php' [reviewer]='backend infra/php')

say() { printf '%s\n' "$*"; }
die() { printf 'PAROU: %s\n' "$*" >&2; exit 1; }
env_get() { sed -n "s/^$1=//p" .env 2>/dev/null | tail -1; }
free_mb() { awk '/^MemAvailable:/ {print int($2 / 1024)}' /proc/meminfo; }

[[ $VERSION =~ ^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$ && $MODE =~ ^(conferir|--montar|--pronta)$ ]] || { sed -n '2,5p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
[[ $EUID == 0 ]] || die 'rode como root.'
COMMIT=$(git rev-parse HEAD) || die 'não é um repositório git.'
LIVE_VERSION=$(env_get APP_VERSION)
PORT=$(env_get APP_PORT); SITE="http://127.0.0.1:${PORT:-8088}/api/v1"
LIVE=$(curl -fsS --max-time 10 "$SITE/version" 2>/dev/null | sed -n 's/.*"gitSha":"\([0-9a-f]*\)".*/\1/p'); LIVE=${LIVE:-$(env_get GIT_SHA)}

args_of() { # argumentos do Compose que entram na imagem
  case "$1" in
    web) echo "VITE_SITE_ORIGIN=$(v=$(env_get VITE_SITE_ORIGIN); echo "${v:-https://orvya.net}")" ;;
    backend|reviewer) echo "COMPOSER_DEV=$(v=$(env_get COMPOSER_DEV); echo "${v:-1}")" ;;
  esac
}
# A imagem serve ao commit se saiu deste roteiro, com os mesmos argumentos, e nada do que ela copia mudou desde então.
serves() { # serves <imagem> <serviço>
  local from args
  from=$(docker image inspect --format "{{index .Config.Labels \"$LABEL\"}}" "$1" 2>/dev/null) && [[ $from =~ ^[0-9a-f]{40}$ ]] || return 1
  args=$(docker image inspect --format "{{index .Config.Labels \"$LABEL.args\"}}" "$1")
  [[ $args == "$(args_of "$2")" ]] || return 1
  # shellcheck disable=SC2086
  git diff --quiet "$from" "$COMMIT" -- .dockerignore "infra/docker/${FILE[$2]}.Dockerfile" ${INPUTS[$2]} 2>/dev/null
}
# O Chromium, o LibreOffice e o leitor de PDF entram na imagem sem versão fixa, e a camada deles fica no cache da montagem: só a
# data em que foram baixados, que vai numa etiqueta da imagem, diz que ficaram velhos.
packages_of() { docker image inspect --format "{{index .Config.Labels \"$LABEL.pacotes\"}}" "$1" 2>/dev/null; } # packages_of <imagem>
outdated() { # outdated <imagem> <serviço>
  local since
  [[ $2 =~ ^(court-browser|engine|backend|reviewer)$ ]] || return 1
  since=$(packages_of "$1") # sem a etiqueta, conta como a mais velha
  [[ ${since:-1970-01-01} < $(date -u -d "$PACOTES_DIAS days ago" +%F) ]]
}

if [[ $MODE == --pronta ]]; then
  for s in "${SERVICES[@]}"; do serves "orvya-php/$s:$VERSION" "$s" || { say "Falta montar orvya-php/$s:$VERSION para o commit ${COMMIT:0:8}."; exit 1; }; done
  say "As imagens da $VERSION servem ao commit ${COMMIT:0:8}."; exit 0
fi

# ------------------------------------------------------------------------------------------------ conferência
problems=()
no() { problems+=("$1"); }
[[ $(git symbolic-ref --short -q HEAD) == main ]] || no 'a pasta não está na main.'
[[ $LIVE =~ ^[0-9a-f]{7,40}$ ]] && git merge-base --is-ancestor "$LIVE" "$COMMIT" 2>/dev/null || no "o commit ${COMMIT:0:8} não contém o que está no ar (${LIVE:-desconhecido})."
[[ $VERSION != "$LIVE_VERSION" && $(printf '%s\n' "$LIVE_VERSION" "$VERSION" | sort -V | tail -1) == "$VERSION" ]] || no "a versão $VERSION não é maior que a do ar ($LIVE_VERSION)."
free=$(free_mb); (( free >= MEM_MB + FOLGA_MB )) || no "memória disponível: $free MB; precisa de $((MEM_MB + FOLGA_MB)) MB."
disk=$(df --output=avail -BG /var/lib/docker | tail -1 | tr -dc 0-9); (( disk >= DISCO_GB )) || no "disco livre: $disk GB; precisa de $DISCO_GB GB."
awk -v n="$(nproc)" '{exit !($1 < n)}' /proc/loadavg || no "processador ocupado (carga $(cut -d' ' -f1 /proc/loadavg) em $(nproc) núcleos)."
exec 8>/run/lock/montagem-vps.lock
flock -n 8 || no 'há outra montagem em andamento (trava /run/lock/montagem-vps.lock).'
for unit in odsign-deploy orvya-php-backup odsign-backup-db $([[ -n ${MONTAGEM_PELO_AGENTE:-} ]] || echo orvya-deploy); do
  [[ $(systemctl show -p ActiveState --value "$unit.service") != activating ]] || no "trabalho em andamento: $unit."
done
# O docker-init só inicia o contêiner e guarda na linha de comando tudo o que ele rodou (a interface em HMR começa por um
# "pnpm install"): não é tarefa pesada. A instalação de verdade aparece no processo filho, que continua contando.
busy=$(ps -eo pid=,args= | grep -E '(docker(-compose| compose| buildx)? .*build|vite(\.js)? build|gradle[^ ]* |composer (install|update)|npm (ci|install)|docker save|pg_restore|pg_dump)' | grep -vE "grep|montar\.sh|^ *[0-9]+ /sbin/docker-init " | head -3 | cut -c1-110)
[[ -z $busy ]] || no "outra tarefa pesada em andamento: $busy"

say "Orvya $VERSION, commit ${COMMIT:0:8} ($(git log -1 --format=%s))"
say "No ar: $LIVE_VERSION, commit $LIVE. Memória disponível: $free MB. Disco livre: $disk GB."
dirty=$(git status --porcelain)
[[ -z $dirty ]] || { say 'AVISO: estas mudanças sem commit não entram:'; sed 's/^/  /' <<<"$dirty"; }
[[ $(git rev-parse -q --verify origin/main) == "$COMMIT" ]] || say 'AVISO: a main local é diferente da última main conhecida do GitHub.'
declare -A FROM=(); build=()
for s in "${SERVICES[@]}"; do
  if serves "orvya-php/$s:$VERSION" "$s"; then FROM[$s]=pronta; say "  $s: já montada"
  elif serves "orvya-php/$s:$LIVE_VERSION" "$s" && ! outdated "orvya-php/$s:$LIVE_VERSION" "$s"; then FROM[$s]=reaproveitar; say "  $s: igual à $LIVE_VERSION, reaproveita"
  else FROM[$s]=montar; build+=("$s"); say "  $s: monta"; fi
done
say "Limites: ${MEM_MB} MB de memória, $CPUS núcleos; interrompe com menos de $MINIMO_MB MB livres na máquina."
if (( ${#problems[@]} )); then say 'Não pode começar:'; printf '  - %s\n' "${problems[@]}"; exit 1; fi
if [[ $MODE == conferir ]]; then say "Pode montar: scripts/montar.sh $VERSION --montar"; exit 0; fi

# ------------------------------------------------------------------------------------------------ montagem
tmp=$(mktemp -d /var/tmp/montagem-orvya.XXXXXX); log=$tmp/montagem.log; made=(); ok=0; watcher=''
finish() {
  trap - EXIT INT TERM
  [[ -z $watcher ]] || kill "$watcher" 2>/dev/null
  docker rm -f "$BOX" >/dev/null 2>&1
  if (( ! ok )); then
    [[ ! -s $tmp/motivo ]] || say "PAROU: $(cat "$tmp/motivo")" >&2
    [[ ! -s $log ]] || { say 'Fim do registro:'; tail -40 "$log"; }
    for ref in "${made[@]}"; do docker image rm "$ref" >/dev/null 2>&1; done
    say 'A montagem não terminou; nada mudou na produção.' >&2
  fi
  rm -rf -- "$tmp"
  (( ok )) || exit 1
}
trap finish EXIT; trap 'exit 1' INT TERM

mkdir "$tmp/src" && git archive "$COMMIT" | tar -x -C "$tmp/src" || die 'não foi possível separar o código do commit.'
docker rm -f "$BOX" >/dev/null 2>&1
docker run -d --name "$BOX" --privileged --memory "${MEM_MB}m" --memory-swap "${MEM_MB}m" --cpus "$CPUS" --cpu-shares 128 \
  --oom-score-adj 1000 -v montagem-buildkit:/var/lib/buildkit -v "$tmp/src:/src:ro" "$BUILDKIT" --oci-max-parallelism 2 >/dev/null \
  || die 'o contêiner da montagem não subiu.'
for _ in $(seq 30); do docker exec "$BOX" buildctl debug workers >/dev/null 2>&1 && break; sleep 1; done
box_cgroup=/sys/fs/cgroup/system.slice/docker-$(docker inspect -f '{{.Id}}' "$BOX").scope

# Vigia: interrompe com pouca memória na máquina e mede a memória e a resposta do site.
( low=0; echo "$free" > "$tmp/menor"; echo 0 > "$tmp/pico"; echo 0 > "$tmp/site"
  while sleep 2; do
    now=$(free_mb); (( now >= $(cat "$tmp/menor") )) || echo "$now" > "$tmp/menor"
    used=$(awk '/^(anon|shmem|kernel) / {t += $2} END {print int(t / 1048576)}' "$box_cgroup/memory.stat" 2>/dev/null || echo 0)
    (( ${used:-0} <= $(cat "$tmp/pico") )) || echo "$used" > "$tmp/pico"
    ms=$(curl -s -o /dev/null --max-time 10 -w '%{time_total}' "$SITE/readyz" | awk '{print int($1 * 1000)}')
    (( ${ms:-0} <= $(cat "$tmp/site") )) || echo "$ms" > "$tmp/site"
    if (( now < MINIMO_MB )); then low=$((low + 1)); else low=0; fi
    if (( low >= 2 )); then echo "a memória livre da máquina caiu para $now MB." > "$tmp/motivo"; docker kill "$BOX" >/dev/null 2>&1; exit; fi
  done ) 8>&- & watcher=$!

image() { # image <opções do buildctl>: monta $ref e a entrega ao Docker
  docker exec "$BOX" buildctl build --progress plain --frontend dockerfile.v0 --local context=/src --local dockerfile=/src/infra/docker \
    "$@" --output "type=docker,name=$ref" 2>>"$log" | docker load >>"$log" 2>&1
}
started=$SECONDS; declare -A renewed=()
for s in "${SERVICES[@]}"; do
  ref=orvya-php/$s:$VERSION
  case "${FROM[$s]}" in
    pronta) continue ;;
    reaproveitar) docker tag "orvya-php/$s:$LIVE_VERSION" "$ref" || die "não foi possível reaproveitar $s."; made+=("$ref"); continue ;;
  esac
  opts=(--opt "filename=${FILE[$s]}.Dockerfile" --opt "label:$LABEL=$COMMIT" --opt "label:$LABEL.args=$(args_of "$s")")
  [[ -z ${STAGE[$s]:-} ]] || opts+=(--opt "target=${STAGE[$s]}")
  [[ -z $(args_of "$s") ]] || opts+=(--opt "build-arg:$(args_of "$s")")
  t=$SECONDS; say "Montando $s..."; made+=("$ref"); ready=0
  # Sem o cache, os pacotes são baixados de novo, e a data deles recomeça; com ele, continuam os da versão no ar.
  if outdated "orvya-php/$s:$LIVE_VERSION" "$s"; then
    fresh=(--opt "label:$LABEL.pacotes=$(date -u +%F)")
    [[ -n ${renewed[${FILE[$s]}]:-} ]] || fresh+=(--no-cache) # o backend e o reviewer saem do mesmo Dockerfile
    if image "${opts[@]}" "${fresh[@]}"; then ready=1; renewed[${FILE[$s]}]=1
    else say "AVISO: os pacotes de $s não foram renovados; a montagem segue com os de antes, e a próxima tenta de novo."; fi
  fi
  (( ready )) || image "${opts[@]}" --opt "label:$LABEL.pacotes=$(packages_of "orvya-php/$s:$LIVE_VERSION")" || die "a imagem $s não foi montada."
  say "  $s: $((SECONDS - t)) s"
done
took=$((SECONDS - started))

# ------------------------------------------------------------------------------------------------ conferência do resultado
inside() { docker run --rm --network none --memory 512m --entrypoint sh "orvya-php/$1:$VERSION" -c "$2"; } # inside <serviço> <comando>
tree='find app config database routes -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum'
for s in "${SERVICES[@]}"; do serves "orvya-php/$s:$VERSION" "$s" || die "a imagem $s não é do commit ${COMMIT:0:8}."; done
want=$(cd "$tmp/src/backend" && sh -c "$tree")
for s in backend reviewer; do [[ $(inside $s "cd /var/www/html && $tree") == "$want" ]] || die "o código da imagem $s não é o do commit."; done
inside backend 'test -s /var/www/html/vendor/autoload.php && php -r "require \"/var/www/html/vendor/autoload.php\";"' || die 'o backend está sem as dependências.'
[[ $(inside realtime 'cat /app/server.mjs /app/lib.mjs | sha256sum') == "$(cat "$tmp/src/services/realtime/"{server,lib}.mjs | sha256sum)" ]] || die 'o realtime não é o do commit.'
inside engine 'node --check /app/dist/main.js && test -d /app/node_modules' || die 'o engine está incompleto.'
inside court-browser 'node --check /app/browser/courtBrowser.js && command -v chromium >/dev/null' || die 'o court-browser está incompleto.'
inside postgres 'test -f "$(pg_config --pkglibdir)/vector.so"' || die 'o postgres está sem o pgvector.'
inside web 'cd /usr/share/nginx/html && list=$(grep -oE "/assets/[A-Za-z0-9_./-]+" index.html | sort -u) && [ -n "$list" ] && for f in $list; do test -s ".$f" || exit 1; done' || die 'a interface está incompleta.'
docker exec "$BOX" buildctl prune --keep-storage "$((CACHE_GB * 1000))" >/dev/null 2>&1

ok=1
say "Pronto em $took s. Pico da montagem: $(cat "$tmp/pico") MB. Menor memória livre da máquina: $(cat "$tmp/menor") MB. Resposta mais lenta do site: $(cat "$tmp/site") ms."
say "Imagens da $VERSION no servidor, sem publicar. Para publicar, com a ordem do dono: Super Admin › Orvya › Sistema › Alterar versão, com o número $VERSION."
say 'A publicação copia o banco e a versão no ar para o S3 antes de trocar (docs/publicacao.md).'
