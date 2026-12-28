import { EMOJI_GROUPS, fold } from '@orvya/shared/whatsapp';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SearchField } from '@/components/Field';
import { Sheet } from '@/components/Sheet';
import { Text } from '@/components/Text';
import { colors, radius, space } from '@/theme';

/** Lado de cada emoji: a área de toque de um dedo. */
const CELL = 44;

/** Os emojis do atendimento, por grupo; com pesquisa, só os que combinam. */
export function EmojiGrid({
  term = '',
  room,
  onPick,
}: {
  term?: string;
  /** Largura para as colunas. */
  room: number;
  onPick: (emoji: string) => void;
}) {
  const wanted = fold(term.trim());
  const cell = room / Math.max(1, Math.floor(room / CELL));
  const groups = wanted
    ? [
        {
          label: 'Resultados',
          items: EMOJI_GROUPS.flatMap(({ items }) => items).filter(([, name]) => fold(name).includes(wanted)),
        },
      ]
    : EMOJI_GROUPS;
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.groups}
    >
      {groups.map(({ label, items }) => (
        <View key={label}>
          <Text variant="smallStrong" tone="muted" accessibilityRole="header" style={styles.title}>
            {label}
          </Text>
          <View style={styles.grid}>
            {items.map(([emoji, name]) => (
              <Pressable
                key={emoji}
                accessibilityRole="button"
                accessibilityLabel={name}
                onPress={() => onPick(emoji)}
                style={({ pressed }) => [styles.cell, { width: cell }, pressed && styles.pressed]}
              >
                <Text variant="title" maxFontSizeMultiplier={1}>
                  {emoji}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
      {!!wanted && !groups[0].items.length && (
        <Text tone="muted" align="center">
          Nenhum emoji encontrado
        </Text>
      )}
    </ScrollView>
  );
}

/** Folha com todos os emojis: para reagir com um que não está na barra e, no iPhone, para pôr um na mensagem. */
export function EmojiSheet({
  open,
  title = 'Reagir',
  onClose,
  onClosed,
  onPick,
}: {
  open: boolean;
  title?: string;
  onClose: () => void;
  /** Depois que a folha saiu da tela. */
  onClosed?: () => void;
  onPick: (emoji: string) => void;
}) {
  const { width } = useWindowDimensions();
  const [term, setTerm] = useState('');
  return (
    <Sheet
      open={open}
      onClose={onClose}
      onClosed={() => {
        setTerm('');
        onClosed?.();
      }}
      title={title}
      tall
    >
      <SearchField value={term} onSearch={setTerm} label="Pesquisar emojis" style={styles.search} />
      <EmojiGrid
        term={term}
        room={Math.min(width, 560) - space.lg * 2}
        onPick={(emoji) => {
          onPick(emoji);
          onClose();
        }}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  search: { marginHorizontal: space.lg, marginBottom: space.sm },
  groups: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.sm },
  title: { paddingVertical: space.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { height: CELL, alignItems: 'center', justifyContent: 'center', borderRadius: radius.control },
  pressed: { backgroundColor: colors.pressed },
});
