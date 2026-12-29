import { MEDIA_LABEL } from '@orvya/shared/whatsapp';
import { Image } from 'expo-image';
import { Platform, StyleSheet, View } from 'react-native';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/Text';
import { authenticatedSource } from '@/lib/api';
import { colors, radius, space, type Color } from '@/theme';
import { mediaPath } from './media';
import type { Message, Quoted } from './types';

/** Ícone de cada tipo de mensagem que não é texto. */
export const TYPE_ICON: Record<string, IconName> = {
  image: 'image',
  sticker: 'smile',
  video: 'video',
  audio: 'microphone',
  voice: 'microphone',
  document: 'file-alt',
  location: 'map-marker-alt',
  contacts: 'user',
  revoked: 'ban',
};

/** A mensagem que está sendo respondida, no mesmo formato em que a API devolve a citada. */
export function quoteOf(message: Message): Quoted {
  const type = message.revoked ? 'revoked' : message.type;
  const text = message.body ?? message.transcript;
  return {
    id: message.id,
    direction: message.direction,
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

export const quotedAuthor = ({ direction }: Quoted, contactName: string) =>
  direction === 'OUT' ? 'Escritório' : contactName;

/**
 * Mensagem citada, no balão e junto da caixa: a faixa ao lado, quem escreveu e o texto; na mídia, o ícone do tipo com a legenda ou o
 * nome do arquivo e, na foto, a miniatura no canto.
 */
export function Quote({
  quoted,
  contactName,
  bare,
}: {
  quoted: Quoted;
  contactName: string;
  /** Já dentro de uma superfície só dela: sem o fundo cinza. */
  bare?: boolean;
}) {
  const icon = quoted.type ? TYPE_ICON[quoted.type] : undefined;
  const picture = (quoted.type === 'image' || quoted.type === 'sticker') && quoted.mediaReady;
  const color: Color = quoted.direction === 'OUT' ? colors.link : colors.done;
  return (
    <View style={[styles.quote, bare && styles.bare]}>
      <View style={[styles.edge, { backgroundColor: color }]} />
      <View style={styles.body}>
        <Text variant="smallStrong" numberOfLines={1} style={{ color }}>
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
    // O canto acompanha, por dentro, o do balão de cada plataforma.
    borderRadius: Platform.OS === 'android' ? 8 : radius.control,
    borderCurve: 'continuous',
    backgroundColor: colors.neutral,
  },
  bare: { backgroundColor: undefined },
  edge: { width: 4 },
  body: { flexShrink: 1, flexGrow: 1, paddingHorizontal: space.sm, paddingVertical: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  text: { flexShrink: 1 },
  thumb: { width: 48, minHeight: 48 },
});
