import { MEDIA_LABEL } from '@orvya/shared/whatsapp';
import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/Text';
import { authenticatedSource } from '@/lib/api';
import { colors, radius, space, type Color } from '@/theme';
import { nameColorOf } from './ContactAvatar';
import { mediaPath } from './media';
import type { Message, Quoted } from './types';

/** Ícone de cada tipo de mensagem que não é texto, cheio e do tamanho das letras: na prévia da lista e nas citações. */
export const TYPE_SIGN: Record<string, IconName> = {
  image: 'kind-image',
  sticker: 'sticker',
  video: 'kind-video',
  audio: 'kind-voice',
  voice: 'kind-voice',
  document: 'kind-document',
  location: 'kind-location',
  contacts: 'kind-contact',
  revoked: 'ban',
};

/** A mensagem que está sendo respondida, no mesmo formato em que a API devolve a citada. */
export function quoteOf(message: Message): Quoted {
  const type = message.revoked ? 'revoked' : message.type;
  const text = message.body ?? message.transcript;
  return {
    id: message.id,
    direction: message.direction === 'OUT' ? 'OUT' : 'IN',
    author: message.author,
    authorId: message.authorId,
    preview: text ?? MEDIA_LABEL[message.type] ?? 'Mensagem',
    type,
    text,
    mediaName: message.media?.name ?? null,
    mediaReady: message.media?.status === 'READY',
  };
}

/** O que a citada diz; uma API anterior só manda a prévia, já com o nome do tipo. */
export const quotedText = ({ type, text, mediaName, preview }: Quoted) =>
  type ? text || mediaName || (type === 'contacts' ? 'Contato' : MEDIA_LABEL[type]) || preview : preview;

/** Quem escreveu a citada: "Você" para as do escritório, como no WhatsApp; num grupo, quem foi. */
export const quotedAuthor = ({ direction, author }: Quoted, contactName: string) =>
  direction === 'OUT' ? 'Você' : (author ?? contactName);

/**
 * Mensagem citada, no balão e junto da caixa: a faixa ao lado, quem escreveu e o texto; na mídia, o ícone do tipo com a legenda
 * ou o nome do arquivo e, na foto, a miniatura no canto.
 */
export function Quote({
  quoted,
  contactName,
  strip,
}: {
  quoted: Quoted;
  contactName: string;
  /** A faixa da largura da tela em cima da caixa: o nome maior e o canto livre para o X. */
  strip?: boolean;
}) {
  const icon = quoted.type ? TYPE_SIGN[quoted.type] : undefined;
  const picture = (quoted.type === 'image' || quoted.type === 'sticker') && quoted.mediaReady;
  const color: Color =
    quoted.direction === 'OUT' ? colors.link : quoted.authorId ? nameColorOf(quoted.authorId) : colors.done;
  return (
    <View style={[styles.quote, strip && styles.strip]}>
      <View style={[styles.edge, { backgroundColor: color }]} />
      <View style={[styles.body, strip && styles.stripBody]}>
        <Text variant={strip ? 'strong' : 'smallStrong'} numberOfLines={1} style={{ color }}>
          {quotedAuthor(quoted, contactName)}
        </Text>
        <View style={styles.line}>
          {icon && <Icon name={icon} size="small" color={colors.muted} />}
          <Text variant="small" tone="muted" numberOfLines={2} style={styles.text}>
            {quotedText(quoted)}
          </Text>
        </View>
      </View>
      {picture && (
        <Image
          source={authenticatedSource(mediaPath(quoted.id))}
          style={styles.thumb}
          contentFit="cover"
          cachePolicy="memory"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  quote: {
    flexDirection: 'row',
    minHeight: 44,
    overflow: 'hidden',
    // O canto acompanha, por dentro, o do balão.
    borderRadius: radius.control,
    borderCurve: 'continuous',
    backgroundColor: colors.neutral,
  },
  strip: { minHeight: 63 },
  stripBody: { justifyContent: 'center', gap: 2, paddingRight: 36 },
  edge: { width: 4 },
  body: { flexShrink: 1, flexGrow: 1, paddingHorizontal: space.sm, paddingVertical: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  text: { flexShrink: 1 },
  thumb: { width: 48, minHeight: 48 },
});
