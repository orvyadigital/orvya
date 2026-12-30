import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

/** O que o próprio iPhone desenha com todas as páginas. Texto puro fica de fora: ele erra os acentos. */
export const canShowDocument = (name: string) => /\.(pdf|docx?|xlsx?|pptx?|rtf)$/i.test(name);

/** Um documento que está no aparelho, inteiro: rola pelas páginas e amplia com dois dedos. */
export function DocumentView({ uri, name, onError }: { uri: string; name: string; onError: () => void }) {
  return (
    <WebView
      source={{ uri }}
      // Só o arquivo escolhido: nada de scripts, de endereços de dentro dele nem de cópia guardada.
      originWhitelist={['*']}
      onShouldStartLoadWithRequest={({ url }) => url.startsWith('file:')}
      allowingReadAccessToURL={uri}
      javaScriptEnabled={false}
      incognito
      onError={onError}
      accessibilityLabel={name}
      style={styles.view}
    />
  );
}

const styles = StyleSheet.create({ view: { flex: 1, width: '100%', backgroundColor: 'transparent' } });
