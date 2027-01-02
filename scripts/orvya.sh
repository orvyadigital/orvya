#!/usr/bin/env bash
# Orvya (Laravel): comandos do ambiente Docker em Linux, macOS e WSL.
set -euo pipefail
cd "$(dirname "$0")/.."

ensure_env() {
  [ -f .env ] && return 0
  (umask 077 && cp .env.example .env) # guarda todas as chaves: só o dono lê
  for key in SESSION_SECRET ENCRYPTION_KEY; do sed -i.bak "s|^$key=\$|$key=$(openssl rand -base64 32 | tr -d '\n' | sed 's/[&|]/\\&/g')|" .env; done
  sed -i.bak "s|^APP_KEY=\$|APP_KEY=base64:$(openssl rand -base64 32 | tr -d '\n' | sed 's/[&|]/\\&/g')|" .env
  for key in POSTGRES_PASSWORD APP_DB_PASSWORD ADMIN_DB_PASSWORD REDIS_PASSWORD S3_SECRET_KEY; do sed -i.bak "s|^$key=\$|$key=$(openssl rand -hex 16)|" .env; done
  for key in ENGINE_TOKEN REALTIME_TOKEN; do sed -i.bak "s|^$key=\$|$key=$(openssl rand -hex 32)|" .env; done
  # Senha das contas fictícias: própria de cada instalação, nunca a do README.
  sed -i.bak "s|^DEMO_PASSWORD=\$|DEMO_PASSWORD=Demo-$(openssl rand -hex 8)|" .env
  rm -f .env.bak
  echo 'Arquivo .env criado com segredos locais.'
}

# Subida da instalação inteira: para a fila e o agendador antes de recriar os contêineres, para que nenhum job rode
# enquanto o PostgreSQL é recriado ou o setup aplica migrations e o rls.sql (mesma regra de scripts/deploy-agent.sh).
# Com serviços nomeados, sobe só eles, sem parar nada.
stop_workers() {
  [ $# -eq 0 ] || return 0
  docker compose stop horizon scheduler >/dev/null 2>&1 || true
}

# Valor do .env, sem as aspas e o comentário no fim da linha que o Compose aceita.
env_get() { sed -n "s/^$1=//p" .env 2>/dev/null | tail -1 | sed 's/[[:space:]]#.*//' | tr -d "\"' \r" || true; }

# Apagar os volumes leva o banco, os arquivos, a fila e os números de WhatsApp conectados por QR Code: nunca em produção e,
# fora dela, só com o nome do projeto digitado.
confirm_wipe() {
  local project typed=''
  if [ "${APP_ENV:-}" = production ] || [ "$(env_get APP_ENV)" = production ]; then
    echo 'Esta instalação é de produção (APP_ENV=production): o banco e os arquivos não são apagados por aqui.' >&2
    exit 1
  fi
  project="${COMPOSE_PROJECT_NAME:-$(env_get COMPOSE_PROJECT_NAME)}"
  project="${project:-$(sed -n 's/^name: *//p' docker-compose.yml)}"
  echo "Isto apaga o banco, os arquivos e a fila do projeto $project. Não há como desfazer." >&2
  read -r -p "Digite $project para confirmar: " typed || true
  if [ -z "$typed" ] || [ "$typed" != "$project" ]; then echo 'O nome não confere: nada foi apagado.' >&2; exit 1; fi
}

wipes_volumes() { # o -v do docker compose down, sozinho, junto de outra opção curta ou por extenso
  local arg
  for arg in "$@"; do
    case "$arg" in
      --volumes*) return 0 ;;
      --*) ;;
      -*v*) return 0 ;;
    esac
  done
  return 1
}

command="${1:-help}"
[ $# -gt 0 ] && shift
case "$command" in
  env) ensure_env ;;
  up) ensure_env; docker compose build "$@"; stop_workers "$@"; docker compose up -d "$@" ;;
  down) if wipes_volumes "$@"; then confirm_wipe; fi; docker compose down "$@" ;;
  rebuild) ensure_env; docker compose build --no-cache "$@"; stop_workers "$@"; docker compose up -d "$@" ;;
  logs) docker compose logs -f --tail=200 "$@" ;;
  status) docker compose ps ;;
  shell) docker compose exec app bash ;;
  artisan) docker compose exec app php artisan "$@" ;;
  test) docker compose exec app php artisan test "$@" ;;
  reset) confirm_wipe; docker compose down -v; ensure_env; docker compose up -d --build ;;
  *) echo 'Comandos: up | down | rebuild | logs | status | shell | artisan | test | reset (apaga o banco e os arquivos)' ;;
esac
