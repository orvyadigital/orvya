#!/usr/bin/env bash
# Cópias avulsas do Orvya no AWS S3, na mesma conexão do backup diário (/etc/orvya-backup/offsite.env). Rode como root.
#   orvya-copia.sh banco                           só o banco (pg_dump, formato custom)
#   orvya-copia.sh versao [versão]                 as imagens de uma versão (sem número, a do .env)
#   orvya-copia.sh enviar <nome> <caminho>...      arquivos ou pastas, num .tar.zst
#   orvya-copia.sh conferir <chave>                baixa, confere o hash e lê o conteúdo de uma cópia
#   orvya-copia.sh listar [pasta]                  o que há no destino
# Vai direto do comando para o S3, sem arquivo no disco: só o hash e o índice passam por /run, que é memória.
# Cada cópia é baixada de volta e lida; só então ganha ao lado um "<nome>.sha256". Sem ele, a cópia não vale.
# Nunca apaga nem sobrescreve no destino. As imagens de terceiros (Redis, MinIO…) não entram: são fixas pelo digest.
set -euo pipefail
umask 077
ROOT="${ORVYA_PHP_ROOT:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
PG=${ORVYA_PHP_PG_CONTAINER:-orvya-prod-postgres}
ENV_FILE=${ORVYA_OFFSITE_ENV:-/etc/orvya-backup/offsite.env}
SERVICES=(backend web reviewer engine court-browser realtime postgres)

fail() { echo "Cópia falhou: $1" >&2; exit 1; }

if [[ -z ${ORVYA_OFFSITE_TARGET:-} ]]; then
  [[ -r $ENV_FILE ]] || fail "falta $ENV_FILE."
  set -a; . "$ENV_FILE"; set +a
fi
unset AWS_PROFILE
TARGET=${ORVYA_OFFSITE_TARGET%/}
[[ $TARGET =~ ^s3://[a-z0-9][a-z0-9.-]+(/[A-Za-z0-9._/-]+)?$ ]] || fail 'ORVYA_OFFSITE_TARGET deve ser s3://bucket/prefixo.'
[[ ${ORVYA_OFFSITE_ENCRYPTION:-} == sse-kms && -n ${ORVYA_OFFSITE_KMS_KEY_ID:-} ]] || fail 'o destino só aceita SSE-KMS.'
command -v aws >/dev/null || fail 'AWS CLI ausente no host.'
AWS=(aws)
[[ -z ${ORVYA_OFFSITE_S3_ENDPOINT:-} ]] || AWS+=(--endpoint-url "$ORVYA_OFFSITE_S3_ENDPOINT")
SSE=(--sse aws:kms --sse-kms-key-id "$ORVYA_OFFSITE_KMS_KEY_ID")

mem=$(mktemp -d /run/orvya-copia.XXXXXX)
trap 'rm -rf -- "$mem"' EXIT
stamp=$(date -u +%Y%m%dT%H%M%SZ)

# Lê o conteúdo até o fim, sem gravar: o índice do dump ou a lista do .tar.
ler() {
  case "$1" in
    *.dump)
      docker exec -i "$PG" pg_restore --list > "$mem/indice"; cat > /dev/null
      (( $(grep -c 'TABLE DATA' "$mem/indice") > 0 )) || return 1
      echo "$(grep -c 'TABLE DATA' "$mem/indice") tabelas com dados" > "$mem/resumo" ;;
    *.tar.zst)
      zstd -dcq | tar -t > "$mem/indice" || return 1
      [[ -s $mem/indice ]] || return 1
      echo "$(wc -l < "$mem/indice") itens" > "$mem/resumo" ;;
    *.tar)
      tar -t > "$mem/indice" || return 1
      cat > /dev/null
      [[ -s $mem/indice ]] || return 1
      echo "$(wc -l < "$mem/indice") itens" > "$mem/resumo" ;;
    *) fail "tipo de cópia desconhecido: $1." ;;
  esac
}

# Baixa a cópia, calcula o hash e lê o conteúdo na mesma passada. Deixa o hash em $mem/volta.
baixar_e_ler() {
  rm -f "$mem/cano"; mkfifo "$mem/cano"
  sha256sum < "$mem/cano" > "$mem/volta" & local soma=$!
  "${AWS[@]}" s3 cp --only-show-errors "$TARGET/$1" - | tee "$mem/cano" | ler "$1" || { wait "$soma" || true; return 1; }
  wait "$soma"
}

guardar() { # guardar <chave> <comando> [argumentos]: a saída do comando vai para o S3 e é conferida
  local key=$1 bytes; shift
  "${AWS[@]}" s3 ls "$TARGET/$key" >/dev/null 2>&1 && fail "já existe no destino: $key."
  rm -f "$mem/cano"; mkfifo "$mem/cano"
  sha256sum < "$mem/cano" > "$mem/ida" & local soma=$!
  "$@" | tee "$mem/cano" | "${AWS[@]}" s3 cp --only-show-errors "${SSE[@]}" --expected-size 20000000000 - "$TARGET/$key" \
    || fail "o envio de $key não terminou; o que ficou no destino não tem .sha256 e não vale."
  wait "$soma"
  baixar_e_ler "$key" || fail "a cópia não pôde ser lida: $key."
  [[ $(cut -c1-64 "$mem/ida") == "$(cut -c1-64 "$mem/volta")" ]] || fail "o hash da cópia não confere: $key."
  printf '%s  %s\n' "$(cut -c1-64 "$mem/ida")" "$(basename "$key")" \
    | "${AWS[@]}" s3 cp --only-show-errors "${SSE[@]}" - "$TARGET/$key.sha256" || fail "o .sha256 de $key não foi gravado."
  bytes=$("${AWS[@]}" s3 ls "$TARGET/$key" | awk 'NR==1 {print $3}')
  echo "Conferido no S3: $TARGET/$key ($bytes bytes, $(cat "$mem/resumo"))"
}

dump_banco() { docker exec "$PG" pg_dump -U orvya --format=custom orvya; }
imagens_zst() { docker save "$@" | zstd -q -T2 -3 -c; }
pasta_zst() { tar -c -C / --ignore-failed-read "$@" | zstd -q -T2 -3 -c; }

copia_versao() {
  local version=${1:-} refs=() s ids mark
  [[ -n $version ]] || version=$(sed -n 's/^APP_VERSION=//p' "$ROOT/.env" | tail -1)
  [[ $version =~ ^[0-9A-Za-z][0-9A-Za-z._-]*$ ]] || fail "versão inválida: $version."
  for s in "${SERVICES[@]}"; do
    docker image inspect "orvya-php/$s:$version" >/dev/null 2>&1 || fail "falta a imagem orvya-php/$s:$version."
    refs+=("orvya-php/$s:$version")
  done
  ids=$(docker image inspect --format '{{.Id}}' "${refs[@]}"); mark=$(sha256sum <<<"$ids" | cut -c1-8)
  # As mesmas imagens já conferidas no destino não são enviadas de novo.
  if "${AWS[@]}" s3 ls "$TARGET/versoes/orvya-versao-$version-$mark-" 2>/dev/null | grep -q '\.sha256$'; then
    echo "A versão $version já está conferida no S3 (versoes/orvya-versao-$version-$mark-*)."
    return 0
  fi
  guardar "versoes/orvya-versao-$version-$mark-$stamp.tar.zst" imagens_zst "${refs[@]}"
}

case "${1:-}" in
  banco) guardar "banco/orvya-banco-$stamp.dump" dump_banco ;;
  versao) copia_versao "${2:-}" ;;
  enviar)
    [[ ${2:-} =~ ^[a-z0-9][a-z0-9._-]*$ && $# -ge 3 ]] || fail 'uso: enviar <nome> <caminho>...'
    name=$2; shift 2; paths=()
    for p in "$@"; do p=$(realpath -e -- "$p") || fail "não existe: $p."; paths+=("${p#/}"); done
    guardar "arquivos/orvya-$name-$stamp.tar.zst" pasta_zst "${paths[@]}" ;;
  conferir)
    [[ -n ${2:-} ]] || fail 'uso: conferir <chave>'
    baixar_e_ler "$2" || fail "a cópia não pôde ser lida: $2."
    # O hash está no .sha256 ao lado; nos conjuntos diários (php-*.tar) de antes dessa marca, só nos metadados.
    want=$("${AWS[@]}" s3 cp --only-show-errors "$TARGET/$2.sha256" - 2>/dev/null | cut -c1-64) || true
    if [[ -z $want ]]; then
      bucket=${TARGET#s3://}; prefix=${bucket#*/}; bucket=${bucket%%/*}
      want=$("${AWS[@]}" s3api head-object --bucket "$bucket" --key "$prefix/$2" --query Metadata.sha256 --output text)
    fi
    [[ $want == "$(cut -c1-64 "$mem/volta")" ]] || fail "o hash não confere: $2."
    echo "Confere: $TARGET/$2 ($(cat "$mem/resumo"))" ;;
  listar) "${AWS[@]}" s3 ls --human-readable "$TARGET/${2:+${2%/}/}" ;;
  *) sed -n '2,12p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac
