#!/usr/bin/env bash
# Reaproveita a parte nativa do iPhone entre um envio e outro: ela leva quase todo o tempo da montagem e muda pouco. Quem diz
# se ela é a mesma é a impressão digital do Expo, no workflow. Roda no macOS, chamado por enviar-testflight.sh.
#
# Uso:
#   nativo-ios.sh guardar <app.xcarchive> <entitlements.plist> <pasta>
#     Copia o app montado para a pasta, sem as telas, sem o perfil e sem a assinatura da Apple.
#   nativo-ios.sh trocar <pasta> <app.xcarchive> <versão> <build> <app.mobileprovision> <chaveiro>
#     Faz um app novo com o que foi guardado: põe as telas de agora, a versão e o build, e assina.
#   EXPO_PUBLIC_APPLE_SIGN_IN no ambiente, nos dois: o app guardado com o botão da Apple não serve a um perfil sem ele.
set -euo pipefail
cd "$(dirname "$0")/.."

plist=/usr/libexec/PlistBuddy
inside=Products/Applications/Orvya.app

# Assina de dentro para fora: primeiro as bibliotecas, depois o app, que inclui a assinatura delas.
sign() {
  local app=$1
  shift
  if [ -d "$app/PlugIns" ] || [ -d "$app/Extensions" ]; then
    echo 'O app tem extensões, que esta troca não sabe assinar.' >&2
    return 1
  fi
  if [ -d "$app/Frameworks" ]; then
    find "$app/Frameworks" -maxdepth 1 \( -name '*.framework' -o -name '*.dylib' \) -print0 \
      | while IFS= read -r -d '' library; do
        codesign --force --timestamp=none "${identity[@]}" "$library"
      done
  fi
  codesign --force --timestamp=none "${identity[@]}" "$@" "$app"
}

case "${1:-}" in
  guardar)
    archive=$2 entitlements=$3 store=$4
    rm -rf "$store"
    mkdir -p "$store"
    ditto "$archive" "$store/Orvya.xcarchive"
    app="$store/Orvya.xcarchive/$inside"
    rm -rf "$app/main.jsbundle" "$app/assets" "$app/embedded.mobileprovision"
    identity=(--sign -)
    sign "$app"
    cp "$entitlements" "$store/entitlements.plist"
    printf '%s' "$EXPO_PUBLIC_APPLE_SIGN_IN" > "$store/entrar-com-apple"
    ;;
  trocar)
    store=$2 archive=$3 version=$4 build=$5 profile=$6 keychain=$7
    if [ "$(cat "$store/entrar-com-apple")" != "$EXPO_PUBLIC_APPLE_SIGN_IN" ]; then
      echo 'O perfil de agora difere do que valia para o app guardado em "Entrar com a Apple".' >&2
      exit 1
    fi
    rm -rf "$archive"
    ditto "$store/Orvya.xcarchive" "$archive"
    app="$archive/$inside"
    npx expo export:embed --platform ios --dev false --entry-file node_modules/expo-router/entry.js \
      --bundle-output "$app/main.jsbundle" --assets-dest "$app" --bytecode
    # Só o formato do Hermes: um arquivo de texto aqui seria um app lento para abrir, ou que não abre.
    [ "$(head -c 8 "$app/main.jsbundle" | xxd -p)" = c61fbc03c103191f ]
    [ -d "$app/assets" ]
    $plist -c "Set :CFBundleShortVersionString $version" -c "Set :CFBundleVersion $build" "$app/Info.plist"
    $plist -c "Set :ApplicationProperties:CFBundleShortVersionString $version" \
      -c "Set :ApplicationProperties:CFBundleVersion $build" "$archive/Info.plist"
    cp "$profile" "$app/embedded.mobileprovision"
    identity=(--sign 'Apple Distribution' --keychain "$keychain")
    sign "$app" --entitlements "$store/entitlements.plist"
    ;;
  *)
    echo 'Uso: nativo-ios.sh guardar <arquivo> <entitlements> <pasta> | trocar <pasta> <arquivo> <versão> <build> <perfil> <chaveiro>' >&2
    exit 2
    ;;
esac
