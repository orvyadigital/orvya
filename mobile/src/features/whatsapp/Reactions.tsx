import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Glyph } from '@/components/Icon';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { haptics } from '@/lib/haptics';
import { colors, floatingShadow, size, space } from '@/theme';
import { putMessage } from './api';
import type { Message } from './types';

/** As seis da barra do WhatsApp; o "+" abre a lista completa. */
const QUICK: [emoji: string, name: string][] = [
  ['👍', 'Joinha'],
  ['❤️', 'Coração'],
  ['😂', 'Rindo'],
  ['😮', 'Surpresa'],
  ['😢', 'Triste'],
  ['🙏', 'Obrigado'],
];

/** Reage, troca ou tira (o mesmo emoji de novo): a tela muda na hora e volta atrás se a Meta recusar. */
export function useReact(conversationId: string) {
  const client = useQueryClient();
  const toast = useToast();
  const { mutate, isPending } = useMutation({
    mutationFn: ({ message, emoji }: { message: Message; emoji: string }) =>
      api.post<Message>(`/whatsapp/messages/${message.id}/reaction`, { emoji }),
    onMutate: ({ message, emoji }) =>
      putMessage(client, conversationId, {
        ...message,
        reactions: { ...message.reactions, out: emoji || undefined },
      }),
    onSuccess: (saved) => putMessage(client, conversationId, saved),
    onError: (error, { message }) => {
      putMessage(client, conversationId, message);
      toast.error(error);
    },
  });
  return (message: Message, emoji: string) => {
    if (isPending) return;
    haptics.tap();
    mutate({ message, emoji: emoji === message.reactions.out ? '' : emoji });
  };
}

/** Barra de reações, que aparece ao segurar uma mensagem. */
export function ReactionBar({
  current,
  onPick,
  onMore,
  style,
}: {
  /** Reação atual do escritório: fica marcada, e escolhê-la de novo a tira. */
  current: string | undefined;
  onPick: (emoji: string) => void;
  onMore: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  // A que foi escolhida na lista completa também aparece, para dar para tirar.
  const extra = current && !QUICK.some(([emoji]) => emoji === current) ? current : null;
  return (
    <View style={[styles.bar, style]}>
      {QUICK.map(([emoji, name]) => (
        <Pressable
          key={emoji}
          accessibilityRole="button"
          accessibilityLabel={emoji === current ? `Tirar ${name}` : name}
          accessibilityState={{ selected: emoji === current }}
          onPress={() => onPick(emoji)}
          style={[styles.item, emoji === current && styles.current]}
        >
          <Text variant="section" maxFontSizeMultiplier={1}>
            {emoji}
          </Text>
        </Pressable>
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={extra ? `Tirar ${extra}` : 'Mais emojis'}
        onPress={() => (extra ? onPick(extra) : onMore())}
        style={[styles.item, extra ? styles.current : styles.more]}
      >
        {extra ? (
          <Text variant="section" maxFontSizeMultiplier={1}>
            {extra}
          </Text>
        ) : (
          <Glyph name="plus" size={20} color={colors.muted} />
        )}
      </Pressable>
    </View>
  );
}

export const REACTION_BAR_HEIGHT = 52;

const styles = StyleSheet.create({
  bar: {
    ...floatingShadow,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    height: REACTION_BAR_HEIGHT,
    paddingHorizontal: space.xs + 2,
    borderRadius: REACTION_BAR_HEIGHT / 2,
    backgroundColor: colors.raised,
  },
  item: {
    width: size.control,
    height: size.control,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: size.control / 2,
  },
  current: { backgroundColor: colors.primary100 },
  more: { backgroundColor: colors.neutral },
});
