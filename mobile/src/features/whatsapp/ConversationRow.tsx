import { listTime } from '@orvya/shared/whatsapp';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Counter } from '@/components/Badge';
import { Icon, type IconName } from '@/components/Icon';
import { Menu, spokenActions, type MenuAction } from '@/components/Menu';
import { RowLine, useBackdrop } from '@/components/Surface';
import { SwipeRow, type SwipeAction, type SwipeItem } from '@/components/SwipeRow';
import { Text } from '@/components/Text';
import { colors, space, typography } from '@/theme';
import { ContactAvatar } from './ContactAvatar';
import { isUnread } from './labels';
import { quotedText, TYPE_ICON } from './Quote';
import { lastStatusOf, STATUS } from './status';
import type { Conversation } from './types';

const ANDROID = Platform.OS === 'android';
/** A foto da lista e a distância até o nome, as do WhatsApp de cada plataforma: as arquivadas, em cima, se alinham com elas. */
export const PHOTO = ANDROID ? 52 : 58;
export const PHOTO_GAP = ANDROID ? space.md : space.md + 2;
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
  const preview = previewOf(conversation);
  const status = lastStatusOf(conversation);
  const kind = TYPE_ICON[conversation.lastMessage?.type ?? ''];
  const time = lastMessageAt && listTime(lastMessageAt);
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
        preview,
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
      <View>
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
            <Text
              variant={ANDROID ? 'small' : 'body'}
              tone={pending ? 'primary' : 'muted'}
              maxFontSizeMultiplier={1.3}
            >
              {time}
            </Text>
          )}
        </View>
        <View style={[styles.line, styles.preview]}>
          {(status || kind) && (
            <View style={styles.signs}>
              {status && <Icon name={STATUS[status].icon} size="small" color={STATUS[status].color} />}
              {kind && <Icon name={kind} size="small" color={colors.muted} />}
            </View>
          )}
          <Text
            tone={pending ? 'default' : 'muted'}
            numberOfLines={details || handoffReason ? 1 : 2}
            style={styles.grow}
          >
            {preview}
          </Text>
          {blocked && <Mark icon="ban" />}
          {muted && <Mark icon="bell-slash" />}
          {pinned && <Mark icon="pin" />}
          {unread > 0 ? (
            <Counter value={unread} tone="primary" />
          ) : (
            markedUnread && <View style={styles.dot} />
          )}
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
        {!last && <RowLine inset={0} />}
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
  row: { flexDirection: 'row', alignItems: 'center', gap: PHOTO_GAP, paddingLeft: space.lg },
  // No iPhone, toda linha tem a altura de duas de prévia, com o texto no alto, na direção da foto.
  body: {
    flex: 1,
    minWidth: 0,
    minHeight: ANDROID ? 76 : 84,
    justifyContent: ANDROID ? 'center' : 'flex-start',
    gap: 2,
    paddingVertical: ANDROID ? space.sm : space.sm + 2,
    paddingRight: space.lg,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // As marcas e o contador ficam na primeira linha da prévia, embaixo da hora.
  preview: { alignItems: 'flex-start' },
  // Na altura da primeira linha da prévia e perto dela, como no WhatsApp.
  signs: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: typography.body.lineHeight,
    marginRight: -space.xs + 2,
  },
  grow: { flex: 1, minWidth: 0 },
  dot: { width: 12, height: 12, marginTop: space.xs, borderRadius: 6, backgroundColor: colors.primary },
  handoff: { color: colors.warningText },
  check: {
    position: 'absolute',
    right: -2,
    bottom: -2,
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
