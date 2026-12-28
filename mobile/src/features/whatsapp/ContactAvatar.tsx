import { contactInitials } from '@orvya/shared/whatsapp';
import { StyleSheet, View } from 'react-native';
import { Glyph } from '@/components/Icon';
import { Text } from '@/components/Text';
import { colors, type Color } from '@/theme';
import type { Conversation } from './types';

/** Fundo claro e letra escura da mesma cor: cada conversa fica sempre com a sua, a mesma do web. */
const LOOKS: { background: Color; text: Color }[] = [
  { background: colors.primary100, text: colors.primaryText },
  { background: colors.successSoft, text: colors.successText },
  { background: colors.warningSoft, text: colors.warningText },
  { background: colors.dangerSoft, text: colors.dangerText },
  { background: colors.avatar, text: colors.avatarText },
];

export const lookOf = (id: string) =>
  LOOKS[Array.from(id).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0) % LOOKS.length];

export type AvatarOf = Pick<Conversation, 'id' | 'contact' | 'profileName'>;

/** Letra das iniciais, um papel de texto para cada tamanho de foto. */
const letterOf = (side: number) =>
  side >= 88 ? 'greeting' : side >= 52 ? 'section' : side >= 40 ? 'heading' : 'smallStrong';

/** Quem está do outro lado: as iniciais do nome ou, só com o telefone, o desenho de uma pessoa. O nome vem sempre ao lado. */
export function ContactAvatar({ conversation, size }: { conversation: AvatarOf; size: number }) {
  const { background, text } = lookOf(conversation.id);
  const initials = contactInitials(conversation.contact?.name ?? conversation.profileName);
  return (
    <View
      style={[styles.box, { width: size, height: size, borderRadius: size / 2, backgroundColor: background }]}
    >
      {initials ? (
        <Text variant={letterOf(size)} maxFontSizeMultiplier={1} style={{ color: text }}>
          {initials}
        </Text>
      ) : (
        <Glyph name="user" size={Math.round(size * 0.56)} color={text} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({ box: { alignItems: 'center', justifyContent: 'center' } });
