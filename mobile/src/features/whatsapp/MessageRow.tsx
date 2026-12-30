import { memo, useRef, type ComponentRef, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { hour, MEDIA_LABEL } from '@orvya/shared/whatsapp';
import { Glyph, Icon } from '@/components/Icon';
import type { MenuAction } from '@/components/Menu';
import { useFill } from '@/components/Surface';
import { Text } from '@/components/Text';
import { DRAWER_EDGE } from '@/lib/device';
import { haptics } from '@/lib/haptics';
import { useHandler } from '@/lib/useHandler';
import { alpha, colors, hairline, radius, space } from '@/theme';
import { motion } from '@/theme/motion';
import { PersonAvatar } from './ContactAvatar';
import { Failure, MessageBubble, Reactions, type BubbleProps } from './MessageBubble';
import type { Rect } from './MessageFocus';
import { quotedText } from './Quote';
import { isSound, senderOf, STATUS, statusOf } from './status';
import { unreadLabel } from './timeline';
import type { Message } from './types';

/** Até onde o balão acompanha o dedo e a partir de onde soltar responde. */
const REACH = 72;
const REPLY_AT = 48;
/** A foto de quem escreveu num grupo, ao lado do último balão da sequência. */
const AUTHOR = 30;

/** O que o leitor de tela diz de uma mensagem inteira. */
export function spokenMessage(message: Message, contactName: string): string {
  const status = statusOf(message);
  const kind = message.type === 'text' ? null : (MEDIA_LABEL[message.type] ?? null);
  return [
    senderOf(message) ?? (message.direction === 'IN' ? contactName : 'Escritório'),
    message.payload?.forwarded && 'encaminhada',
    message.replyTo && `em resposta a ${quotedText(message.replyTo)}`,
    message.revoked ? 'mensagem apagada' : kind,
    !message.revoked && (message.transcript ?? message.body),
    hour(message.sentAt),
    message.edited && 'editada',
    status && STATUS[status].label.toLowerCase(),
  ]
    .filter(Boolean)
    .join(', ');
}

/** Uma mensagem na conversa: arrastar para a direita responde, segurar abre as opções e, na seleção, o toque marca. */
export const MessageRow = memo(function MessageRow({
  message,
  bubble,
  canReply,
  selecting,
  selected,
  disabled,
  highlighted,
  actions,
  onReply,
  onForward,
  onHold,
  onToggle,
  onReactions,
}: {
  message: Message;
  bubble: Omit<BubbleProps, 'message'>;
  canReply: boolean;
  /** Escolhendo mensagens: o balão não responde a mais nada. */
  selecting: boolean;
  selected: boolean;
  /** Não pode ser escolhida. */
  disabled: boolean;
  /** A que a pessoa foi procurar a partir de uma citação. */
  highlighted: boolean;
  /** As opções da mensagem, para o leitor de tela. */
  actions: MenuAction[];
  onReply: (message: Message) => void;
  /** Encaminhar direto, no botão ao lado da foto, do vídeo e do documento. Ausente quando não dá. */
  onForward?: (message: Message) => void;
  onHold: (message: Message, rect: Rect) => void;
  onToggle: (id: string) => void;
  onReactions?: (message: Message, rect: Rect) => void;
}) {
  const box = useRef<ComponentRef<typeof View>>(null);
  const x = useSharedValue(0);
  const armed = useSharedValue(false);
  const mine = message.direction === 'OUT';
  const measure = (then: (rect: Rect) => void) =>
    box.current?.measureInWindow((left, top, width, height) => then({ x: left, y: top, width, height }));
  const hold = useHandler(() => {
    haptics.tap();
    measure((rect) => onHold(message, rect));
  });
  const reply = () => onReply(message);
  const swipe = Gesture.Pan()
    .enabled(canReply && !selecting)
    // Só para a direita: para cima e para baixo, quem anda é a conversa. A borda da tela é do gesto de voltar.
    .activeOffsetX(14)
    .failOffsetX(-8)
    .failOffsetY([-10, 10])
    .hitSlop({ left: -DRAWER_EDGE / 2 })
    .onUpdate(({ translationX }) => {
      const to = Math.max(0, translationX - 14);
      x.set(to < REPLY_AT ? to : Math.min(REACH, REPLY_AT + (to - REPLY_AT) * 0.35));
      const ready = to >= REPLY_AT;
      if (ready !== armed.get()) {
        armed.set(ready);
        if (ready) scheduleOnRN(haptics.selection);
      }
    })
    .onEnd(() => {
      if (armed.get()) scheduleOnRN(reply);
    })
    .onFinalize(() => {
      armed.set(false);
      x.set(withSpring(0, motion.slide));
    });
  const press = Gesture.LongPress()
    .enabled(!selecting)
    .minDuration(300)
    .maxDistance(12)
    .runOnJS(true)
    .onStart(() => hold());
  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  const arrow = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [8, REPLY_AT], [0, 1], 'clamp'),
    transform: [{ scale: interpolate(x.get(), [8, REPLY_AT], [0.5, 1], 'clamp') }],
  }));
  const authorId = !mine && bubble.contact.isGroup ? message.authorId : null;
  const spoken = actions.filter(({ hidden, disabled: off }) => !hidden && !off);
  const quick =
    !selecting &&
    !!onForward &&
    message.media?.status === 'READY' &&
    !isSound(message.type) &&
    !message.revoked;
  const content = (
    <View
      style={[styles.row, mine ? styles.mine : styles.theirs, (selected || highlighted) && styles.marked]}
    >
      {canReply && (
        <Animated.View pointerEvents="none" style={[styles.arrow, arrow]}>
          <Icon name="reply" size="text" color={colors.muted} />
        </Animated.View>
      )}
      {selecting && Platform.OS !== 'android' && (
        <View style={[styles.check, selected && styles.checked, disabled && styles.off]}>
          {selected && <Icon name="check" size="small" color={colors.inverse} />}
        </View>
      )}
      {!!authorId && (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.author, moved]}
        >
          {bubble.last && <PersonAvatar id={authorId} name={message.author ?? null} size={AUTHOR} />}
        </Animated.View>
      )}
      <Animated.View
        pointerEvents={selecting ? 'none' : 'auto'}
        style={[styles.side, mine && styles.end, moved]}
      >
        <View style={[styles.beside, mine && styles.reversed]}>
          <View
            ref={box}
            collapsable={false}
            accessibilityActions={spoken.map(({ label }) => ({ name: label, label }))}
            onAccessibilityAction={({ nativeEvent }) =>
              spoken.find(({ label }) => label === nativeEvent.actionName)?.onPress()
            }
            // A mídia e os endereços têm os próprios botões: ali, o leitor passa por cada parte.
            accessible={!message.media && message.type !== 'contacts' && message.type !== 'location'}
            accessibilityLabel={spokenMessage(message, bubble.contactName)}
          >
            <MessageBubble message={message} {...bubble} />
          </View>
          {quick && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Encaminhar"
              hitSlop={6}
              onPress={() => onForward?.(message)}
              style={({ pressed }) => [styles.quick, pressed && styles.off]}
            >
              <Glyph name="forward-full" size={20} color={colors.inverse} />
            </Pressable>
          )}
        </View>
        <Reactions
          message={message}
          contactName={bubble.contactName}
          onPress={onReactions && (() => measure((rect) => onReactions(message, rect)))}
        />
        <Failure message={message} />
      </Animated.View>
    </View>
  );
  if (selecting)
    return (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selected, disabled }}
        accessibilityLabel={spokenMessage(message, bubble.contactName)}
        disabled={disabled}
        onPress={() => {
          haptics.selection();
          onToggle(message.id);
        }}
        style={disabled && styles.off}
      >
        {content}
      </Pressable>
    );
  return <GestureDetector gesture={Gesture.Race(swipe, press)}>{content}</GestureDetector>;
});

/** O dia no meio da conversa e, ao rolar, a data que flutua no alto dela. */
export const Chip = ({ children, floating }: { children: string; floating?: boolean }) => (
  <View style={[styles.chip, floating && styles.floating, { backgroundColor: useFill() }]}>
    <Text variant="smallStrong" align="center" accessibilityRole={floating ? undefined : 'header'}>
      {children}
    </Text>
  </View>
);

/** Aviso no meio da conversa: o que mudou no grupo ("Ana entrou") e a importação do celular. */
export const Notice = ({ children }: { children: string }) => (
  <View style={styles.notice}>
    <Text variant="small" align="center">
      {children}
    </Text>
  </View>
);

/** "Mensagens não lidas: 3", numa faixa clara de ponta a ponta. */
export const UnreadMark = ({ count, unheard }: { count: number; unheard: boolean }): ReactNode => (
  <View style={styles.unread}>
    <Text variant="strong" align="center" accessibilityRole="header">
      {unreadLabel(count, unheard)}
    </Text>
  </View>
);

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: 2 },
  author: { alignSelf: 'flex-end', width: AUTHOR, height: AUTHOR, marginRight: 6 },
  mine: { justifyContent: 'flex-end' },
  theirs: { justifyContent: 'flex-start' },
  marked: { backgroundColor: colors.primarySoft },
  side: { flex: 1, alignItems: 'flex-start' },
  end: { alignItems: 'flex-end' },
  beside: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  reversed: { flexDirection: 'row-reverse' },
  quick: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: alpha(colors.gray, 0.4),
  },
  arrow: {
    position: 'absolute',
    left: space.md,
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: colors.neutral,
  },
  check: {
    width: 24,
    height: 24,
    marginRight: space.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.control,
  },
  checked: { borderColor: colors.primary, backgroundColor: colors.primary },
  off: { opacity: 0.4 },
  chip: {
    alignSelf: 'center',
    minWidth: 100,
    marginTop: space.xxl,
    marginBottom: space.md,
    paddingHorizontal: space.md,
    paddingVertical: 1,
    borderRadius: radius.pill,
  },
  floating: { marginVertical: space.sm },
  notice: {
    alignSelf: 'center',
    maxWidth: 288,
    marginVertical: space.xs,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: colors.primarySoft,
  },
  unread: {
    marginTop: space.sm,
    marginBottom: space.md,
    paddingVertical: 5,
    borderBottomWidth: hairline,
    borderBottomColor: colors.border,
    backgroundColor: alpha(colors.raised, 0.6),
  },
});
