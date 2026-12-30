import { contactInitials } from '@orvya/shared/whatsapp';
import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { Glyph } from '@/components/Icon';
import { Text } from '@/components/Text';
import { authenticatedSource } from '@/lib/api';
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

export type AvatarOf = Pick<Conversation, 'id' | 'contact' | 'profileName' | 'isGroup' | 'photoAt'>;

/** Letra das iniciais, um papel de texto para cada tamanho de foto. */
const letterOf = (side: number) =>
  side >= 88 ? 'greeting' : side >= 52 ? 'section' : side >= 40 ? 'heading' : 'smallStrong';

/**
 * Quem está do outro lado: a foto do perfil, que só os números por QR Code trazem, as iniciais do nome ou, só com o
 * telefone, o desenho de uma pessoa; num grupo, o de várias. O nome vem sempre ao lado.
 */
export function ContactAvatar({ conversation, size }: { conversation: AvatarOf; size: number }) {
  const { background, text } = lookOf(conversation.id);
  const { id, contact, profileName, isGroup, photoAt } = conversation;
  const initials = isGroup ? null : contactInitials(contact?.name ?? profileName);
  return (
    <View
      style={[styles.box, { width: size, height: size, borderRadius: size / 2, backgroundColor: background }]}
    >
      {initials ? (
        <Text variant={letterOf(size)} maxFontSizeMultiplier={1} style={{ color: text }}>
          {initials}
        </Text>
      ) : (
        <Glyph name={isGroup ? 'users' : 'user'} size={Math.round(size * 0.56)} color={text} />
      )}
      {photoAt && (
        <Image
          source={authenticatedSource(`/whatsapp/conversations/${id}/photo`, { v: photoAt })}
          style={[StyleSheet.absoluteFill, { borderRadius: size / 2 }]}
          contentFit="cover"
          // Só na memória: nada do escritório fica gravado no aparelho.
          cachePolicy="memory"
          recyclingKey={`${id}:${photoAt}`}
          transition={120}
        />
      )}
    </View>
  );
}

/** Alguém de um grupo: as iniciais na cor da pessoa. O WhatsApp não manda a foto de cada membro. */
export function PersonAvatar({ id, name, size }: { id: string; name: string | null; size: number }) {
  return (
    <ContactAvatar
      size={size}
      conversation={{ id, contact: null, profileName: name, isGroup: false, photoAt: null }}
    />
  );
}

/** A cor do nome de quem escreve num grupo: sempre a mesma para a mesma pessoa, e a das iniciais dela. */
export const nameColorOf = (id: string): Color => lookOf(id).text;

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
