#!/usr/bin/env bash
# Segura o envio até os testes da mesma execução do GitHub Actions acabarem: o app é montado ao mesmo tempo que eles rodam, e
# nada vai para a Apple sem que tenham passado.
#
# Uso: scripts/esperar-testes.sh, com GH_TOKEN (leitura das execuções), GITHUB_REPOSITORY e GITHUB_RUN_ID no ambiente.
#   TESTES_DISPENSADOS=sim aceita que eles não tenham rodado, como em "Run workflow" com os testes desligados.
set -euo pipefail

name='Tipos, lint e testes'
deadline=$((SECONDS + ${ESPERA_MAXIMA:-1800}))
said=
while :; do
  # Uma consulta que falha não derruba uma montagem de uma hora: tenta de novo até o prazo.
  result=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?filter=latest&per_page=100" \
    --jq ".jobs[] | select(.name == \"$name\") | .conclusion // \"andamento\"" 2> /dev/null) || result=
  case "$result" in
    success)
      echo 'Os testes passaram.'
      exit 0
      ;;
    skipped)
      if [ "${TESTES_DISPENSADOS:-nao}" = sim ]; then
        echo 'Envio sem os testes, como pedido no disparo.'
        exit 0
      fi
      echo '::error::Os testes não rodaram: nada foi enviado.'
      exit 1
      ;;
    '' | andamento) ;;
    *)
      echo "::error::Os testes não passaram ($result): nada foi enviado."
      exit 1
      ;;
  esac
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo '::error::Os testes não terminaram a tempo: nada foi enviado.'
    exit 1
  fi
  [ -n "$said" ] || echo 'Esperando os testes…'
  said=1
  sleep 15
done
