import { Pressable, StyleSheet, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { Divider } from '@/components/Surface';
import { Text } from '@/components/Text';
import { colors, size, space } from '@/theme';

/** Perguntas prontas, uma por linha: um toque, e ela vai. */
export function SuggestionList({
  labels,
  onChoose,
}: {
  labels: string[];
  onChoose: (index: number) => void;
}) {
  return (
    <View>
      <Divider />
      {labels.map((label, index) => (
        <View key={label}>
          <Pressable
            accessibilityRole="button"
            onPress={() => onChoose(index)}
            style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.pressed }]}
          >
            <Text variant="input" style={styles.label}>
              {label}
            </Text>
            <Icon name="ask" color={colors.muted} />
          </Pressable>
          <Divider />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: size.large,
    paddingVertical: space.md,
  },
  label: { flex: 1 },
});
