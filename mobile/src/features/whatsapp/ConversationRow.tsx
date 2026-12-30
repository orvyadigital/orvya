import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Counter } from '@/components/Badge';
import { Icon, type IconName } from '@/components/Icon';
import { Menu, spokenActions, type MenuAction } from '@/components/Menu';
import { RowLine, useBackdrop } from '@/components/Surface';
import { SwipeRow, type SwipeAction, type SwipeItem } from '@/components/SwipeRow';
import { Text } from '@/components/Text';
import { colors, space } from '@/theme';
import { ContactAvatar } from './ContactAvatar';
import { useDraft } from './drafts';
import { previewAuthor } from './groups';
import { isUnread } from './labels';
import { quotedText, TYPE_SIGN } from './Quote';
import { InlineIcon, StatusSign } from './Signs';
import { lastStatusOf, STATUS } from './status';
import { rowTime } from './timeline';
import type { Conversation } from './types';

const ANDROID = Platform.OS === 'android';
/** A foto da lista e a distância até o nome, as do WhatsApp Business: as arquivadas, em cima, se alinham com elas. */
export const PHOTO = 56;
export const PHOTO_GAP = space.md;
/** No Android, segurar a linha seleciona, como no WhatsApp de lá; no iPhone, abre o menu com a linha em destaque. */
const HOLD_SELECTS = ANDROID;

/** A última mensagem em texto. Com os sinais de entrega ao lado, não é preciso dizer que foi o escritório. */
export const previewOf = ({ lastDirection, lastPreview, lastMessageAt, lastMessage }: Conversation) =>
  lastMessage
    ? quotedText(lastMessage)
    : `${lastDirection === 'OUT' ? 'Escritório: ' : ''}${lastPreview ?? (lastMessageAt ? '' : 'Conversa nova')}`;

const Mark = ({ icon }: { icon: IconName }) => <Icon name={icon} size="small" color={colors.muted} />;

/** Uma conversa da lista: quem é, quando foi, o começo da última mensagem e o que falta ler. */
export function ConversationRow({
  conversation,
  number,
  last,
  selected,
  selecting,
  actions,
  leading,
  trailing,
  onPress,
  onHold,
}: {
  conversation: Conversation;
  /** Nome do número do escritório, quando há mais de um. */
  number?: string;
  last?: boolean;
  selected?: boolean;
  /** Há linhas selecionadas: o toque marca, em vez de abrir. */
  selecting?: boolean;
  actions: MenuAction[];
  leading: SwipeAction[];
  trailing: SwipeItem[];
  onPress: () => void;
  onHold: () => void;
}) {
  const { name, lastMessageAt, unread, markedUnread, handoffReason, blocked, muted, pinned, assignedTo } =
    conversation;
  const backdrop = useBackdrop();
  const pending = isUnread(conversation);
  // O que ficou por enviar toma o lugar da última mensagem.
  const draft = useDraft(conversation.id);
  const preview = draft || previewOf(conversation);
  const status = draft ? null : lastStatusOf(conversation);
  const author = draft ? null : previewAuthor(conversation);
  const kind = draft ? undefined : TYPE_SIGN[conversation.lastMessage?.type ?? ''];
  const time = lastMessageAt && rowTime(lastMessageAt);
  const details = [number, assignedTo?.name].filter(Boolean).join(' · ');
  const menu = { actions };
  const row = (
    <Pressable
      accessible
      accessibilityRole="button"
      accessibilityLabel={[
        name,
        unread > 0
          ? `${unread} ${unread === 1 ? 'mensagem não lida' : 'mensagens não lidas'}`
          : markedUnread && 'marcada como não lida',
        draft ? `rascunho: ${draft}` : author ? `${author}: ${preview}` : preview,
        status && STATUS[status].label.toLowerCase(),
        time,
        handoffReason && 'precisa da equipe',
        details,
        blocked && 'contato bloqueado',
        muted && 'notificações silenciadas',
        pinned && 'conversa fixada',
      ]
        .filter(Boolean)
        .join(', ')}
      accessibilityState={{ selected: !!selected }}
      accessibilityActions={spokenActions(menu)}
      onAccessibilityAction={({ nativeEvent }) =>
        actions.find(({ label, hidden }) => !hidden && label === nativeEvent.actionName)?.onPress()
      }
      onPress={onPress}
      onLongPress={HOLD_SELECTS ? onHold : undefined}
      delayLongPress={280}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: backdrop },
        pressed && { backgroundColor: colors.pressed },
        selected && { backgroundColor: colors.primarySoft },
      ]}
    >
      <View style={styles.photo}>
        <ContactAvatar conversation={conversation} size={PHOTO} />
        {selected && (
          <View style={styles.check}>
            <Icon name="check" size="small" color={colors.inverse} />
          </View>
        )}
      </View>
      <View style={styles.body}>
        <View style={styles.line}>
          <Text variant="heading" numberOfLines={1} style={styles.grow}>
            {name}
          </Text>
          {time && (
            <Text tone={pending ? 'primary' : 'muted'} maxFontSizeMultiplier={1.3}>
              {time}
            </Text>
          )}
        </View>
        <View style={[styles.line, styles.preview]}>
          {/* Os sinais ficam dentro do texto: a segunda linha começa embaixo deles, na mesma margem do nome. */}
          <Text
            tone={pending ? 'default' : 'muted'}
            numberOfLines={details || handoffReason ? 1 : 2}
            style={styles.grow}
          >
            {status && (
              <>
                <StatusSign status={status} height={11} />{' '}
              </>
            )}
            {!!draft && <Text>Rascunho: </Text>}
            {!!author && `${author}: `}
            {kind && (
              <>
                <InlineIcon name={kind} size={15} color={colors.muted} />{' '}
              </>
            )}
            {preview}
          </Text>
          <View style={styles.marks}>
            {blocked && <Mark icon="ban" />}
            {muted && <Mark icon="bell-slash" />}
            {pinned && <Mark icon="pin-full" />}
            {unread > 0 ? (
              <Counter value={unread} tone="primary" />
            ) : (
              markedUnread && <View style={styles.dot} />
            )}
          </View>
        </View>
        {!!(details || handoffReason) && (
          <Text variant="small" tone="muted" numberOfLines={1}>
            {handoffReason && (
              <Text variant="smallStrong" style={styles.handoff}>
                Precisa da equipe
              </Text>
            )}
            {handoffReason && details ? ' · ' : ''}
            {details}
          </Text>
        )}
        {!last && <RowLine inset={0} end={space.lg} />}
      </View>
    </Pressable>
  );
  return (
    <SwipeRow full leading={leading} trailing={trailing} enabled={!selecting}>
      {HOLD_SELECTS ? (
        row
      ) : (
        <Menu menu={menu} trigger="hold">
          {row}
        </Menu>
      )}
    </SwipeRow>
  );
}

const styles = StyleSheet.create({
  // Toda linha tem a altura de duas de prévia, com o alto do nome na direção do alto da foto.
  row: { flexDirection: 'row', gap: PHOTO_GAP, paddingLeft: space.lg },
  photo: { paddingTop: space.sm + 2 },
  body: {
    flex: 1,
    minWidth: 0,
    minHeight: 80,
    paddingTop: space.sm + 2,
    paddingBottom: space.sm,
    paddingRight: space.lg,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // As marcas e o contador ficam na primeira linha da prévia, embaixo da hora. Sem nenhum, o lugar deles continua vazio.
  preview: { alignItems: 'flex-start' },
  marks: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    minWidth: 27,
    minHeight: 20,
  },
  grow: { flex: 1, minWidth: 0 },
  dot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.primary },
  handoff: { color: colors.warningText },
  check: {
    position: 'absolute',
    right: -2,
    top: PHOTO - 10,
    width: 22,
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.background,
    backgroundColor: colors.primary,
  },
});
