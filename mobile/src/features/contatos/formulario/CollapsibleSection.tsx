import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Chevron } from '@/components/Chevron';
import { FieldCard } from '@/components/FieldCard';
import { RowLine } from '@/components/Surface';
import { Text } from '@/components/Text';
import { haptics } from '@/lib/haptics';
import { colors, space } from '@/theme';

/** Cartão opcional do formulário: começa fechado e se abre quando um envio aponta erro nele, como no web. */
export function CollapsibleSection({
  title,
  summary,
  invalid,
  children,
}: {
  title: string;
  /** O que já há nele, à vista enquanto está fechado (ex.: "3 preenchidos"). */
  summary?: string;
  invalid: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [wasInvalid, setWasInvalid] = useState(invalid);
  if (invalid !== wasInvalid) {
    setWasInvalid(invalid);
    if (invalid) setOpen(true);
  }
  return (
    <FieldCard>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={summary ? `${title}, ${summary}` : title}
        accessibilityState={{ expanded: open }}
        onPress={() => {
          haptics.selection();
          setOpen(!open);
        }}
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}
      >
        <Text variant="input" style={styles.title}>
          {title}
        </Text>
        {!open && !!summary && (
          <Text variant="small" tone="muted">
            {summary}
          </Text>
        )}
        <Chevron open={open} />
        <RowLine inset={space.xl} end={space.xl} />
      </Pressable>
      {open && children}
    </FieldCard>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 46,
    paddingHorizontal: space.xl,
    paddingVertical: space.sm,
  },
  title: { flex: 1 },
  pressed: { backgroundColor: colors.pressed },
});
