import { duration, hour } from '@orvya/shared/whatsapp';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Avatar } from '@/components/Avatar';
import { Button, IconButton } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { useFill } from '@/components/Surface';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { openExternalLink } from '@/lib/links';
import { alpha, colors, size, space, useLayout, useShade, type Color } from '@/theme';
import { keys } from './api';
import type { AvatarOf } from './ContactAvatar';
import { FormattedText } from './FormattedText';
import { isSound, photoBox } from './media';
import { FileCard, MessageMedia, PlayMark } from './MessageMedia';
import type { Outgoing } from './outbox';
import { Quote } from './Quote';
import { senderOf, STATUS, statusOf } from './status';
import type { Message } from './types';

/** Fundo do que o escritório escreve; o que o cliente escreve fica no fundo dos blocos. */
const MINE = colors.primary100;

/** Largura do maior balão, com uma folga do outro lado para se ver quem escreveu. */
export function useBubbleRoom(): number {
  const { width } = useWindowDimensions();
  const { docked } = useLayout();
  const screen = Math.min(docked ? width - size.sidebar : width, size.content);
  return Math.min(Math.round((screen - space.md * 2) * 0.84), 460);
}

/** A ponta do balão, na primeira mensagem de cada sequência. */
function Tail({ mine, color }: { mine: boolean; color: Color }) {
  const shade = useShade();
  return (
    <View pointerEvents="none" style={[styles.tail, mine ? styles.tailMine : styles.tailTheirs]}>
      <Svg width={9} height={13} viewBox="0 0 9 13">
        <Path
          d={mine ? 'M0 0h6.8c1.8 0 2.6 1.6 1.5 3L0 13z' : 'M9 0H2.2C.4 0-.4 1.6.7 3L9 13z'}
          fill={shade(color)}
        />
      </Svg>
    </View>
  );
}

/** O balão: o fundo, a ponta e o respiro. */
function Shell({
  mine,
  first,
  bare,
  media,
  children,
}: {
  mine: boolean;
  first: boolean;
  /** Figurinha: sem fundo. */
  bare?: boolean;
  /** Foto ou vídeo: o respiro é menor. */
  media?: boolean;
  children: ReactNode;
}) {
  const fill = useFill();
  const room = useBubbleRoom();
  const color = mine ? MINE : fill;
  return (
    <View
      style={[
        styles.bubble,
        { maxWidth: room },
        media && styles.withMedia,
        bare ? styles.bare : { backgroundColor: color },
        first && !bare && (mine ? styles.firstMine : styles.firstTheirs),
      ]}
    >
      {first && !bare && <Tail mine={mine} color={color} />}
      {children}
    </View>
  );
}

/** Hora e situação, no canto de baixo do balão. */
function Meta({ message, light }: { message: Message; light?: boolean }) {
  const status = statusOf(message);
  const tone = light ? 'inverse' : 'muted';
  return (
    <View style={styles.meta}>
      {message.edited && (
        <Text variant="tiny" tone={tone} maxFontSizeMultiplier={1.2}>
          Editada
        </Text>
      )}
      <Text variant="tiny" tone={tone} maxFontSizeMultiplier={1.2}>
        {hour(message.sentAt)}
      </Text>
      {status && (
        <Icon
          name={STATUS[status].icon}
          size="small"
          color={light && STATUS[status].color === colors.muted ? colors.inverse : STATUS[status].color}
        />
      )}
    </View>
  );
}

/** Cópia invisível da hora no fim do texto: guarda o lugar dela na última linha, ou abre outra se não couber. */
const MetaSpace = ({ text }: { text: string }) => (
  <Text variant="tiny" maxFontSizeMultiplier={1.2} style={styles.invisible}>
    {` ${text.replace(/ /g, '\u00A0')}`}
  </Text>
);
const metaText = (message: Message) =>
  `\u00A0\u00A0${message.edited ? 'Editada ' : ''}${hour(message.sentAt)}${statusOf(message) ? '\u00A0'.repeat(8) : ''}`;

/** Linha pequena acima do conteúdo: quem escreveu ou "Encaminhada". */
function Above({
  icon,
  children,
  forwarded,
}: {
  icon?: 'assistant' | 'mobile' | 'forward';
  children: string;
  forwarded?: boolean;
}) {
  return (
    <View style={styles.above}>
      {icon && <Icon name={icon} size="small" color={colors.muted} />}
      <Text
        variant={forwarded ? 'small' : 'smallStrong'}
        tone="muted"
        numberOfLines={1}
        style={[styles.shrink, forwarded && styles.italic]}
      >
        {children}
      </Text>
    </View>
  );
}

export interface BubbleProps {
  message: Message;
  conversationId: string;
  contact: AvatarOf;
  contactName: string;
  /** Começa uma sequência: leva a ponta do balão e o nome de quem respondeu. */
  first: boolean;
  /** Dá para transcrever: há o recurso, a pessoa pode escrever e o processo não corre em segredo. */
  transcription: boolean;
  onOpenMedia: (message: Message) => void;
  onOpenQuote?: (id: string) => void;
}

/** Uma mensagem: a do cliente à esquerda, a do escritório à direita. */
export function MessageBubble({
  message,
  conversationId,
  contact,
  contactName,
  first,
  transcription,
  onOpenMedia,
  onOpenQuote,
}: BubbleProps) {
  const room = useBubbleRoom();
  const mine = message.direction === 'OUT';
  const sender = senderOf(message);
  const ready = message.media?.status === 'READY';
  const sound = isSound(message.type);
  const sticker = message.type === 'sticker' && ready;
  const visual = (message.type === 'image' || message.type === 'video') && ready;
  const unsupported = message.type === 'unsupported' && !message.revoked;
  const body = message.type !== 'contacts' && !message.revoked && message.body ? message.body : null;
  const { latitude, longitude, contacts, forwarded } = message.payload ?? {};
  const place = message.type === 'location' && !message.revoked && latitude !== undefined;
  // Onde a hora entra: na última linha do texto, por cima da foto sem legenda, ao lado da duração do áudio ou numa linha dela.
  const inText = !!body || message.revoked || unsupported || (sound && !!message.transcript);
  const over = visual && !body;
  const audioMeta = sound && ready && !message.transcript;
  const end = <MetaSpace text={metaText(message)} />;
  return (
    <Shell mine={mine} first={first} bare={sticker} media={visual}>
      {sender && first && !sticker && (
        <Above
          icon={message.origin === 'AI' ? 'assistant' : message.origin === 'PHONE' ? 'mobile' : undefined}
        >
          {sender}
        </Above>
      )}
      {forwarded && !message.revoked && (
        <Above icon="forward" forwarded>
          Encaminhada
        </Above>
      )}
      {message.replyTo && (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Mostra a mensagem citada"
          disabled={!onOpenQuote}
          onPress={() => onOpenQuote?.(message.replyTo!.id)}
          style={styles.quote}
        >
          <Quote quoted={message.replyTo} contactName={contactName} />
        </Pressable>
      )}
      {message.revoked && (
        <View style={styles.revoked}>
          <Icon name="ban" size="small" color={colors.muted} />
          <Text variant="input" tone="muted" style={[styles.shrink, styles.italic]}>
            Mensagem apagada
            {end}
          </Text>
        </View>
      )}
      {message.media && !message.revoked && (
        <View style={sound && ready && { width: Math.min(room - space.md * 2, 290) }}>
          <MessageMedia
            message={message}
            conversationId={conversationId}
            contact={contact}
            room={Math.min(room - space.xs * 2, 320)}
            meta={audioMeta && <Meta message={message} />}
            onOpen={() => onOpenMedia(message)}
          />
        </View>
      )}
      {place && (
        <Pressable
          accessibilityRole="link"
          onPress={() => void openExternalLink(`https://www.google.com/maps?q=${latitude},${longitude}`)}
          style={styles.place}
        >
          <Icon name="map-marker-alt" color={colors.link} />
          <Text variant="input" tone="primary">
            Ver no mapa
          </Text>
        </Pressable>
      )}
      {message.type === 'contacts' &&
        !message.revoked &&
        contacts?.map(({ name, phones }, index) => (
          <View key={index} style={styles.contact}>
            <Avatar name={name || null} size={40} />
            <View style={styles.shrink}>
              <Text variant="strong">{name || 'Contato'}</Text>
              {phones.map((phone) => (
                <Text
                  key={phone}
                  tone="primary"
                  accessibilityRole="link"
                  onPress={() => void openExternalLink(`tel:${phone.replace(/[^\d+]/g, '')}`)}
                >
                  {phone}
                </Text>
              ))}
            </View>
          </View>
        ))}
      {unsupported && (
        <Text variant="input" tone="muted" style={styles.italic}>
          Esta mensagem só abre no WhatsApp do celular.
          {!body && end}
        </Text>
      )}
      {body && (
        <View style={visual && styles.caption}>
          <FormattedText text={body} end={end} />
        </View>
      )}
      {sound && !message.revoked && (
        <Transcript message={message} conversationId={conversationId} available={transcription} end={end} />
      )}
      {!audioMeta && (
        <View
          pointerEvents="none"
          style={over ? styles.metaOver : inText ? styles.metaCorner : styles.metaLine}
        >
          <Meta message={message} light={over} />
        </View>
      )}
    </Shell>
  );
}

function Transcript({
  message,
  conversationId,
  available,
  end,
}: {
  message: Message;
  conversationId: string;
  available: boolean;
  end: ReactNode;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const ask = useMutation({
    mutationFn: () => api.post(`/whatsapp/messages/${message.id}/transcribe`),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.messages(conversationId) }),
    onError: (error) => void toast.error(error),
  });
  if (message.transcript)
    return (
      <View accessibilityLabel={`Transcrição: ${message.transcript}`} style={styles.transcript}>
        <FormattedText text={message.transcript} end={end} muted />
      </View>
    );
  if (message.media?.status !== 'READY') return null;
  if (message.transcriptStatus === 'PENDING')
    return (
      <Text variant="small" tone="muted">
        Transcrevendo…
      </Text>
    );
  if (!available) return null;
  if (ask.isPending) return <ActivityIndicator size="small" color={colors.muted} style={styles.start} />;
  return (
    <Text variant="small" tone="primary" accessibilityRole="button" onPress={() => ask.mutate()}>
      {message.transcriptStatus === 'FAILED' ? 'Tentar transcrever de novo' : 'Transcrever'}
    </Text>
  );
}

/** Emojis de quem reagiu, numa pílula que encosta no balão. */
export function Reactions({
  message,
  contactName,
  onPress,
}: {
  message: Message;
  contactName: string;
  onPress?: () => void;
}) {
  const { in: theirs, out: ours } = message.reactions;
  const all = [theirs, ours].filter(Boolean);
  if (!all.length) return null;
  const spoken = [theirs && `${contactName} ${theirs}`, ours && `escritório ${ours}`].filter(Boolean);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Reações: ${spoken.join(', ')}`}
      disabled={!onPress}
      onPress={onPress}
      hitSlop={6}
      style={styles.reactions}
    >
      <Text variant="small" maxFontSizeMultiplier={1.1}>
        {[...new Set(all)].join('')}
        {all.length > new Set(all).size ? ` ${all.length}` : ''}
      </Text>
    </Pressable>
  );
}

/** Por que uma mensagem do escritório não chegou. */
export function Failure({ message }: { message: Message }) {
  const status = statusOf(message);
  const bad = status === 'FAILED' || status === 'UNCONFIRMED';
  if (!bad && !(status && message.error)) return null;
  return (
    <View style={styles.failure}>
      {bad && (
        <Text variant="small" align="right" style={{ color: STATUS[status].color }}>
          {STATUS[status].label}
        </Text>
      )}
      {!!message.error && (
        <Text variant="small" tone="muted" align="right">
          {message.error}
        </Text>
      )}
    </View>
  );
}

/** Mensagem a caminho, já no desenho final, com o relógio no lugar da situação. */
export function PendingBubble({
  item,
  first,
  contactName,
  onRetry,
  onDismiss,
}: {
  item: Outgoing;
  first: boolean;
  contactName: string;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const room = Math.min(useBubbleRoom() - space.xs * 2, 320);
  const [photo, setPhoto] = useState<{ width: number; height: number }>();
  const failed = item.state === 'failed';
  const label =
    item.kind === 'voice'
      ? `Mensagem de voz (${duration(item.seconds)})`
      : item.kind === 'text'
        ? item.attachmentName
        : item.kind === 'forward'
          ? item.label
          : null;
  const file = item.kind === 'file' ? item.file : null;
  const picture = !!file?.mime.startsWith('image/');
  const video = !!file?.mime.startsWith('video/');
  const visual = picture || video;
  const body = item.kind === 'voice' ? '' : item.body;
  const time = hour(item.createdAt);
  return (
    <View style={styles.pending}>
      <View style={!failed && styles.sending}>
        <Shell mine first={first} media={visual}>
          {item.kind === 'forward' && (
            <Above icon="forward" forwarded>
              Encaminhada
            </Above>
          )}
          {item.replyTo && (
            <View style={styles.quote}>
              <Quote quoted={item.replyTo} contactName={contactName} />
            </View>
          )}
          {file && visual && (
            <View style={[styles.outgoing, photoBox(photo, room)]}>
              {picture ? (
                <Image
                  source={file.uri}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  cachePolicy="memory"
                  accessibilityLabel={file.name}
                  onLoad={({ source: { width, height } }) => setPhoto({ width, height })}
                />
              ) : (
                <PlayMark />
              )}
              {!failed && !video && <ActivityIndicator color={colors.inverse} />}
            </View>
          )}
          {file && !visual && <FileCard name={file.name} mime={file.mime} size={file.size} />}
          {item.kind === 'document' && <FileCard name={item.name} size={item.size} />}
          {!!label && (
            <View style={styles.place}>
              <Icon
                name={item.kind === 'voice' ? 'microphone' : 'paperclip'}
                size="small"
                color={colors.muted}
              />
              <Text style={styles.shrink}>{label}</Text>
            </View>
          )}
          {!!body && (
            <View style={visual && styles.caption}>
              <FormattedText
                text={body}
                end={<MetaSpace text={`\u00A0\u00A0${time}${'\u00A0'.repeat(8)}`} />}
              />
            </View>
          )}
          <View
            pointerEvents="none"
            style={visual && !body ? styles.metaOver : body ? styles.metaCorner : styles.metaLine}
          >
            <View style={styles.meta}>
              <Text variant="tiny" tone={visual && !body ? 'inverse' : 'muted'} maxFontSizeMultiplier={1.2}>
                {time}
              </Text>
              <Icon
                name={failed ? 'exclamation-circle' : 'clock'}
                size="small"
                color={failed ? colors.alert : visual && !body ? colors.inverse : colors.muted}
                label={failed ? 'Não enviada' : 'Enviando'}
              />
            </View>
          </View>
        </Shell>
      </View>
      {failed && (
        <View accessibilityRole="alert" style={styles.retry}>
          <Text variant="small" tone="danger" align="right" style={styles.shrink}>
            {item.error ?? 'Não foi possível enviar.'}
          </Text>
          <Button size="sm" variant="neutral" title="Tentar de novo" onPress={onRetry} />
          <IconButton small icon="times" label="Descartar mensagem" onPress={onDismiss} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    paddingHorizontal: space.md,
    paddingVertical: 7,
    gap: space.xs,
    borderRadius: 17,
    borderCurve: 'continuous',
  },
  withMedia: { padding: space.xs },
  bare: { paddingHorizontal: 0 },
  firstMine: { borderTopRightRadius: 0 },
  firstTheirs: { borderTopLeftRadius: 0 },
  tail: { position: 'absolute', top: 0 },
  tailMine: { right: -7 },
  tailTheirs: { left: -7 },
  above: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  shrink: { flexShrink: 1 },
  italic: { fontStyle: 'italic' },
  quote: { marginHorizontal: -space.xs, marginTop: -1 },
  revoked: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  place: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 32 },
  contact: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minWidth: 200 },
  caption: { paddingHorizontal: space.sm, paddingBottom: 3 },
  transcript: { paddingTop: 2 },
  start: { alignSelf: 'flex-start' },
  invisible: { color: 'transparent' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  metaCorner: { position: 'absolute', right: 10, bottom: 5 },
  metaLine: { alignSelf: 'flex-end' },
  metaOver: {
    position: 'absolute',
    right: space.sm + 2,
    bottom: space.sm + 2,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 9,
    backgroundColor: alpha('#000000', 0.42),
  },
  reactions: {
    minHeight: 26,
    justifyContent: 'center',
    marginTop: -7,
    marginHorizontal: space.sm,
    paddingHorizontal: 7,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.background,
    backgroundColor: colors.raised,
  },
  failure: { maxWidth: 320, paddingTop: 2, paddingHorizontal: space.xs },
  pending: { alignItems: 'flex-end' },
  sending: { opacity: 0.75 },
  outgoing: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: colors.gray,
  },
  retry: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: space.sm,
    maxWidth: 340,
    paddingTop: space.xs,
  },
});
