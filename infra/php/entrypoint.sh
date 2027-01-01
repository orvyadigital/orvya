#!/bin/sh
# Garante os diretórios graváveis também quando o código vem de um volume montado (desenvolvimento).
set -e
mkdir -p storage/framework/cache storage/framework/sessions storage/framework/views storage/logs bootstrap/cache /var/lib/orvya/database
chown -R www-data:www-data storage bootstrap/cache /var/lib/orvya/database 2>/dev/null || true
# Pasta compartilhada com os agentes do servidor (troca de versão, nome do host e DNS): a aplicação grava os pedidos,
# o agente (root, no servidor) grava situação, log e estado.
if [ -n "${HOST_BRIDGE_DIR:-}" ]; then
  mkdir -p "$HOST_BRIDGE_DIR/deploy/requests" "$HOST_BRIDGE_DIR/deploy/status" "$HOST_BRIDGE_DIR/host/requests" "$HOST_BRIDGE_DIR/host/status" 2>/dev/null || true
  # A aplicação só grava os pedidos. A situação é do root: numa pasta dela, um link simbólico faria o agente gravar em
  # qualquer arquivo do servidor.
  chown www-data:www-data "$HOST_BRIDGE_DIR/deploy/requests" "$HOST_BRIDGE_DIR/host/requests" 2>/dev/null || true
  chown root:root "$HOST_BRIDGE_DIR/deploy/status" "$HOST_BRIDGE_DIR/host/status" 2>/dev/null || true
fi
exec "$@"
