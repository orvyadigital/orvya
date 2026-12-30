#!/usr/bin/env bash
# Acompanha a fila do Mac com chip Apple na mesma execução do GitHub Actions e diz se o envio passa para o Mac Intel. Sem um Mac
# livre em 15 minutos, o GitHub cancela o trabalho antes do primeiro passo: é só nesse caso que a reserva assume. Se um Mac o
# pegou, o que acontecer depois é do envio, e a reserva não o repete.
#
# Uso: scripts/esperar-mac.sh, com GH_TOKEN (leitura das execuções), GITHUB_REPOSITORY, GITHUB_RUN_ID e GITHUB_OUTPUT no
# ambiente. Grava intel=sim ou intel=nao.
set -euo pipefail

name='TestFlight (teste interno)'
# Bem mais que os 15 minutos: o trabalho também espera outro envio em andamento acabar.
deadline=$((SECONDS + ${ESPERA_MAXIMA:-6000}))

answer() {
  echo "intel=$1" >> "$GITHUB_OUTPUT"
  echo "$2"
  exit 0
}

while :; do
  # Uma consulta que falha não decide nada: tenta de novo até o prazo.
  state=$(gh api "repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?filter=latest&per_page=100" \
    --jq ".jobs[] | select(.name == \"$name\") | [.status, .conclusion // \"-\", if (.runner_name // \"\") == \"\" then \"sem-mac\" else \"com-mac\" end] | join(\" \")" \
    2> /dev/null) || state=
  case "$state" in
    'completed cancelled sem-mac' | 'completed failure sem-mac')
      answer sim 'Nenhum Mac com chip Apple saiu da fila: o envio segue pelo Mac Intel.'
      ;;
    in_progress* | completed*)
      answer nao 'O Mac Intel não é necessário.'
      ;;
  esac
  if [ "$SECONDS" -ge "$deadline" ]; then
    echo '::warning::Não deu para saber se um Mac pegou o envio. Se ele não saiu, dispare de novo escolhendo macos-26-intel.'
    answer nao 'A reserva não assume sem essa certeza, para não enviar duas vezes.'
  fi
  sleep 20
done
