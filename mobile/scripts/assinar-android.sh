#!/usr/bin/env bash
# Assina o app da Google Play com a chave de envio. O Gradle monta sem assinar, e a chave só existe durante este passo: as
# bibliotecas da montagem nunca a veem.
#
# Uso: assinar-android.sh conferir        abre a chave e mostra a impressão digital, que é pública
#      assinar-android.sh <arquivo.aab>   assina e confere
#   Segredos no ambiente: ANDROID_UPLOAD_KEYSTORE_BASE64 e ANDROID_UPLOAD_KEYSTORE_PASSWORD.
set -euo pipefail

work=$(mktemp -d)
chmod 700 "$work"
trap 'rm -rf "$work"' EXIT
store="$work/envio.jks"
fail() {
  echo "::error::$1"
  exit 1
}

printf '%s' "${ANDROID_UPLOAD_KEYSTORE_BASE64:?}" | tr -d '[:space:]' | base64 --decode > "$store" 2> /dev/null \
  || fail 'ANDROID_UPLOAD_KEYSTORE_BASE64 não está em base64.'
: "${ANDROID_UPLOAD_KEYSTORE_PASSWORD:?}"
export LC_ALL=C
list=$(keytool -list -v -keystore "$store" -storepass:env ANDROID_UPLOAD_KEYSTORE_PASSWORD 2> /dev/null) \
  || fail 'A chave de envio não abriu: confira o arquivo e a senha nos segredos.'
[ "$(grep -c '^Entry type: PrivateKeyEntry' <<< "$list")" = 1 ] || fail 'O arquivo precisa ter uma chave só.'
alias=$(sed -n 's/^Alias name: //p' <<< "$list" | head -1)

if [ "${1:-}" = conferir ]; then
  echo 'Chave de envio (compare com Play Console › Integridade do app › Assinatura de apps › Certificado da chave de envio):'
  grep -E '^\s*SHA(1|256):' <<< "$list" | head -2
  exit 0
fi

jarsigner -sigalg SHA256withRSA -digestalg SHA-256 -keystore "$store" -storepass:env ANDROID_UPLOAD_KEYSTORE_PASSWORD \
  "${1:?}" "$alias" > /dev/null 2>&1 || fail 'A chave de envio não assinou o app.'
verified=$(jarsigner -verify "$1" 2> /dev/null) || true
grep -q '^jar verified' <<< "$verified" || fail 'A assinatura do app não conferiu.'
echo 'App assinado com a chave de envio.'
