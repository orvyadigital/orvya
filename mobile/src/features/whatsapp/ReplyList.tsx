import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { Row, RowText } from '@/components/Row';
import { Block } from '@/components/Surface';
import { Text } from '@/components/Text';
import { colors, floatingShadow, radius, space } from '@/theme';
import { replyName } from './QuickReplies';
import type { QuickReply } from './types';

const ANDROID = Platform.OS === 'android';
/** Um bloco solto sobre a conversa no iPhone; no Android, parte da barra da caixa. */
const ListBox = ANDROID ? View : Block;

/** Respostas rápidas que combinam com o que vem depois da barra. */
export function ReplyList({
  query,
  options,
  empty,
  maxHeight,
  onChoose,
  onCreate,
  onManage,
  onClose,
}: {
  query: string;
  options: QuickReply[];
  /** O escritório ainda não tem nenhuma. */
  empty: boolean;
  maxHeight: number;
  onChoose: (reply: QuickReply) => void;
  onCreate: (shortcut: string) => void;
  onManage: () => void;
  onClose: () => void;
}) {
  return (
    <ListBox style={styles.list}>
      <View style={styles.listHead}>
        <Text variant="smallStrong" tone="muted" accessibilityRole="header" style={styles.fill}>
          Respostas rápidas
        </Text>
        <Button title="Gerenciar" size="sm" variant="neutral" onPress={onManage} />
        <IconButton icon="times" label="Fechar a lista" small onPress={onClose} />
      </View>
      <ScrollView style={{ maxHeight }} keyboardShouldPersistTaps="always">
        {options.map((reply, index) => (
          <Row
            key={reply.id}
            last={index === options.length - 1}
            onPress={() => onChoose(reply)}
            trailing={
              reply.attachment && (
                <Icon name="paperclip" size="small" color={colors.muted} label="Com anexo" />
              )
            }
          >
            <Text variant="strong" numberOfLines={1}>
              {replyName(reply)}
            </Text>
            <RowText muted>{reply.body || (reply.attachment?.name ?? '')}</RowText>
          </Row>
        ))}
        {!options.length && (
          <View style={styles.none}>
            <Text tone="muted">
              {empty
                ? 'Nenhuma resposta rápida ainda. Crie a primeira e use com a barra.'
                : `Nenhuma resposta rápida com “${query}”.`}
            </Text>
            <Button
              title={query ? `Criar /${query}` : 'Nova resposta rápida'}
              icon="plus"
              size="sm"
              variant="neutral"
              hug
              onPress={() => onCreate(query)}
            />
          </View>
        )}
      </ScrollView>
    </ListBox>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  list: {
    ...(!ANDROID && { ...floatingShadow, paddingTop: space.sm }),
    marginBottom: space.sm,
    overflow: 'hidden',
    borderRadius: radius.card,
    borderCurve: 'continuous',
  },
  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingLeft: ANDROID ? space.sm : space.lg,
    paddingRight: space.sm,
    paddingBottom: space.xs,
  },
  none: { gap: space.md, padding: space.lg },
});
