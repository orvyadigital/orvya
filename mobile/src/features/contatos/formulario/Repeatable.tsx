import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { AddCard, FieldCard, Removable } from '@/components/FieldCard';
import { Text } from '@/components/Text';
import { space } from '@/theme';

/** Linhas que se repetem (telefones, e-mails…): um cartão com o menos vermelho em cada uma e, embaixo, a pílula de adicionar. */
export function Repeatable<T extends { key: number }>({
  title,
  noun,
  addLabel,
  rows,
  max,
  onAdd,
  onRemove,
  children,
}: {
  title?: string;
  /** Nome de uma linha, para o VoiceOver ("telefone"). */
  noun: string;
  addLabel: string;
  rows: T[];
  /** Limite do servidor. */
  max: number;
  onAdd: () => void;
  onRemove: (row: T) => void;
  children: (row: T) => ReactNode;
}) {
  return (
    <View style={styles.group}>
      {!!title && (
        <Text variant="heading" accessibilityRole="header" style={styles.title}>
          {title}
        </Text>
      )}
      {rows.length > 0 && (
        <FieldCard>
          {rows.map((row, index) => (
            <Removable key={row.key} label={`Remover ${noun} ${index + 1}`} onRemove={() => onRemove(row)}>
              {children(row)}
            </Removable>
          ))}
        </FieldCard>
      )}
      {rows.length < max && <AddCard label={addLabel} onPress={onAdd} />}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.md },
  title: { paddingHorizontal: space.xl },
});
