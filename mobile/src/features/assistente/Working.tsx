import { StyleSheet, View } from 'react-native';
import { OrvyaIA } from '@/components/OrvyaIA';
import { Text } from '@/components/Text';
import { space } from '@/theme';

/** Espera de um cartão: a marca pensando e o que o Orvya IA está fazendo. */
export const Working = ({ children }: { children: string }) => (
  <View style={styles.row}>
    <OrvyaIA width={20} motion="thinking" />
    <Text tone="muted" accessibilityLiveRegion="polite" style={styles.text}>
      {children}
    </Text>
  </View>
);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  text: { flex: 1 },
});
