#!/usr/bin/env bash
# Avisa que o backup do Orvya, ou o vigia da idade dele, falhou, seja qual for a causa. Instalado em
# /usr/local/sbin/orvya-php-backup-alert e chamado pelo OnFailure das duas unidades (orvya-php-backup-alert@.service), com o nome
# da que falhou. O aviso vai em JSON ({"text": "..."}) para ORVYA_OFFSITE_ALERT_URL, de /etc/orvya-backup/offsite.env.
set -uo pipefail
unit=${1:?nome da unidade que falhou}

# O motivo é só a linha escrita pelos roteiros do backup: a mensagem de erro da AWS traz dados da conta.
run=$(systemctl show --property=InvocationID --value "$unit.service")
reason=$(journalctl "_SYSTEMD_INVOCATION_ID=$run" --output=cat --no-pager 2>/dev/null | sed -nE 's/^(Backup falhou|ALERTA backup no S3): //p' | tail -n 1 | tr -d '"\\')
text="Orvya, backup no S3: ${reason:-$unit parou antes de terminar (journalctl -u $unit).}"

[[ -n ${ORVYA_OFFSITE_ALERT_URL:-} ]] || { echo "Ninguém foi avisado: falta ORVYA_OFFSITE_ALERT_URL. $text" >&2; exit 1; }
curl -fsS --max-time 15 --retry 3 -X POST -H 'Content-Type: application/json' -d "{\"text\":\"$text\"}" "$ORVYA_OFFSITE_ALERT_URL" >/dev/null \
  || { echo "Falha ao entregar o aviso. $text" >&2; exit 1; }
echo "Avisado. $text"
