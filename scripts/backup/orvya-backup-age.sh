#!/usr/bin/env bash
# Alerta de idade do backup do Orvya no AWS S3 (único destino dos backups): lê o destino (conjuntos php-*), não um registro local.
# Falha de listagem, destino vazio ou destino não configurado é alerta, nunca zero saudável.
# Alertar é terminar com erro: quem avisa é o OnFailure da unidade (orvya-backup-alert.sh), que vale também se este nem rodar.
set -uo pipefail
TARGET=${ORVYA_OFFSITE_TARGET:-}
MAX_HOURS=${ORVYA_OFFSITE_MAX_AGE_HOURS:-26}
SET_PREFIX=${ORVYA_OFFSITE_SET_PREFIX:-php-}

alert() {
  echo "ALERTA backup no S3: $1" >&2
  exit 1
}

[[ -n $TARGET ]] || alert 'ORVYA_OFFSITE_TARGET não definido: não há destino de backup.'
[[ $TARGET =~ ^s3://([a-z0-9][a-z0-9.-]+)(/[A-Za-z0-9._/-]*)?$ ]] || alert 'ORVYA_OFFSITE_TARGET inválido.'
bucket=${BASH_REMATCH[1]}
prefix=${BASH_REMATCH[2]#/}
[[ -z $prefix || $prefix == */ ]] || prefix+=/
[[ $MAX_HOURS =~ ^[0-9]+$ ]] || alert 'ORVYA_OFFSITE_MAX_AGE_HOURS inválido.'
command -v aws >/dev/null || alert 'AWS CLI ausente no host.'
AWS=(aws)
[[ -z ${ORVYA_OFFSITE_S3_ENDPOINT:-} ]] || AWS+=(--endpoint-url "$ORVYA_OFFSITE_S3_ENDPOINT")

newest() { # newest <final do nome>: a data do conjunto mais novo com esse final, ou null
  "${AWS[@]}" s3api list-objects-v2 --bucket "$bucket" --prefix "${prefix}${SET_PREFIX}" --output json \
    --query "sort_by(not_null(Contents, \`[]\`)[?ends_with(Key, '$1')], &LastModified)[-1].LastModified" 2>/dev/null | tr -d '"'
}
# Só conta a cópia conferida, que tem o .sha256 ao lado: a que subiu e não conferiu fica no destino sem ele. Destino ainda sem
# nenhum .sha256 é de antes dessa marca: ali vale a data do conjunto, se ele for anterior à instalação deste roteiro.
installed=0
latest=$(newest .sha256) || alert 'não foi possível listar o destino.'
if [[ -z $latest || $latest == null ]]; then
  latest=$(newest '') || alert 'não foi possível listar o destino.'
  installed=$(stat -c %Y "$0")
fi
[[ -n $latest && $latest != None && $latest != null ]] || alert 'nenhuma cópia no destino.'
modified=$(date -u -d "$latest" +%s 2>/dev/null) || alert 'data inválida no destino.'
(( installed == 0 || modified < installed )) || alert 'a cópia mais nova não foi conferida.'
age=$(( ($(date -u +%s) - modified) / 3600 ))
(( age <= MAX_HOURS )) || alert "última cópia conferida com ${age}h, limite de ${MAX_HOURS}h."
echo "Backup no S3 em dia: ${age}h."
