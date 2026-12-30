import { Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Button } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { RowLine } from '@/components/Surface';
import { Text } from '@/components/Text';
import { colors, size, space } from '@/theme';
import { FormattedText } from './FormattedText';
import { manageReplies, replyName } from './QuickReplies';
import type { QuickReply } from './types';

/**
 * Respostas rápidas que combinam com o que vem depois da barra: um painel de ponta a ponta em cima da caixa, com o atalho em
 * cinza e a primeira linha do texto embaixo dele.
 */
export function ReplyList({
  query,
  options,
  empty,
  maxHeight,
  onChoose,
  onCreate,
  style,
}: {
  query: string;
  options: QuickReply[];
  /** O escritório ainda não tem nenhuma. */
  empty: boolean;
  maxHeight: number;
  onChoose: (reply: QuickReply) => void;
  onCreate: (shortcut: string) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.list, style]}>
      <View style={styles.head}>
        <Text tone="muted" accessibilityRole="header" style={styles.fill}>
          Respostas rápidas
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Editar respostas rápidas"
          hitSlop={space.md}
          onPress={manageReplies}
          style={({ pressed }) => pressed && styles.faded}
        >
          <Text variant="medium" tone="primary">
            Editar
          </Text>
        </Pressable>
      </View>
      <ScrollView style={{ maxHeight }} keyboardShouldPersistTaps="always">
        {options.map((reply, index) => (
          <Pressable
            key={reply.id}
            accessibilityRole="button"
            accessibilityLabel={`${replyName(reply)}: ${reply.body || (reply.attachment?.name ?? '')}`}
            onPress={() => onChoose(reply)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <View style={styles.fill}>
              <Text variant="input" tone="muted" numberOfLines={1}>
                {replyName(reply)}
              </Text>
              <FormattedText line text={firstLine(reply)} />
            </View>
            {reply.attachment && (
              <Icon name="paperclip" size="small" color={colors.muted} label="Com anexo" />
            )}
            {index < options.length - 1 && <RowLine inset={space.lg} />}
          </Pressable>
        ))}
        {!options.length && (
          <View style={styles.none}>
            <Text tone="muted">
              {empty
                ? 'Nenhuma resposta rápida ainda. Crie a primeira e use com a barra.'
                : `Nenhuma resposta rápida com “${query}”.`}
            </Text>
            <Button
              title={query ? `Criar “${query}”` : 'Nova resposta rápida'}
              icon="plus"
              size="sm"
              variant="neutral"
              hug
              onPress={() => onCreate(query)}
            />
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const firstLine = ({ body, attachment }: QuickReply) =>
  body.split('\n').find((line) => line.trim()) ?? attachment?.name ?? '';

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  // Encosta no alto da faixa da caixa, sem deixar ver o fundo entre os dois.
  list: { marginTop: -space.xs, marginBottom: space.xs, backgroundColor: colors.raised },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: size.touch,
    paddingHorizontal: space.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  pressed: { backgroundColor: colors.pressed },
  faded: { opacity: 0.5 },
  none: { gap: space.md, padding: space.lg },
});
