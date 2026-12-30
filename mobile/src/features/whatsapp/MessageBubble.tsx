import { hour } from '@orvya/shared/whatsapp';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Avatar } from '@/components/Avatar';
import { Button, IconButton } from '@/components/Button';
import { Glyph, Icon } from '@/components/Icon';
import { useFill } from '@/components/Surface';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { openExternalLink } from '@/lib/links';
import { colors, hairline, size, space, useLayout, useShade, type Color } from '@/theme';
import { keys } from './api';
import { AudioStrip, SPEAKER } from './AudioStrip';
import { nameColorOf, type AvatarOf } from './ContactAvatar';
import { FormattedText } from './FormattedText';
import { isSound, knownSize, photoBox } from './media';
import type { Rect } from './MessageFocus';
import { FileBlock, INNER, MessageMedia, PhotoFoot, PlayMark } from './MessageMedia';
import type { Outgoing } from './outbox';
import { Quote } from './Quote';
import { StatusSign } from './Signs';
import { senderOf, STATUS, statusOf } from './status';
import type { Message } from './types';

/** Canto do balão. */
export const CORNER = 20;

/** Embaixo do texto e embaixo da hora, até a borda do balão. */
const FOOT = 10;
const META_FOOT = 4;

/** A moldura da cor do balão em volta do cartão do documento. A foto e o vídeo não têm: vão até a borda do balão. */
const FRAME = CORNER - INNER;

/** Cantos da foto: redondos só onde ela encosta no canto do balão, e retos onde há texto em cima ou embaixo. */
const cornersOf = (headed: boolean, captioned: boolean) => ({
  borderTopLeftRadius: headed ? 0 : CORNER,
  borderTopRightRadius: headed ? 0 : CORNER,
  borderBottomLeftRadius: captioned ? 0 : CORNER,
  borderBottomRightRadius: captioned ? 0 : CORNER,
});

/** O que o escritório escreve fica no azul claro; o que o cliente escreve, na cor dos blocos. */
function useBubbleColor(mine: boolean): Color {
  const fill = useFill();
  return mine ? colors.primary100 : fill;
}

/** Larguras na conversa: `text`, a do maior balão, com folga do outro lado; `media`, a de todo áudio, foto e documento. */
function useRoom() {
  const { width } = useWindowDimensions();
  const { docked } = useLayout();
  const screen = Math.min(docked ? width - size.sidebar : width, size.content);
  return {
    text: Math.min(Math.round((screen - space.lg * 2) * 0.84), 460),
    media: Math.min(Math.round(screen * 0.736), 330),
  };
}

/** A ponta do balão: uma curva que sai do canto de baixo, no último de cada sequência. */
const TAIL = {
  width: 26,
  height: 20,
  d: 'M21 0V10C21 14.6 22.9 17.9 25.6 19.4C26.2 19.7 26 20 25.4 20C22.6 20.1 19.6 19.2 17.6 17.6C15 19.2 11.5 20 8 20H0V0z',
};

/** Desenhada para a direita, a do escritório; a do cliente é a mesma no espelho. */
function Tail({ mine, color }: { mine: boolean; color: Color }) {
  const shade = useShade();
  const { width, height, d } = TAIL;
  return (
    <View pointerEvents="none" style={[styles.tail, mine ? styles.tailMine : styles.tailTheirs]}>
      <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
        <Path d={d} fill={shade(color)} />
      </Svg>
    </View>
  );
}

/** O balão: o fundo, a ponta e o respiro. */
function Shell({
  mine,
  last,
  bare,
  framed,
  full,
  children,
}: {
  mine: boolean;
  last: boolean;
  /** Sem fundo nem ponta: a figurinha. */
  bare?: boolean;
  /** Documento: só uma moldura fina em volta. */
  framed?: boolean;
  /** Foto ou vídeo: de borda a borda. */
  full?: boolean;
  children: ReactNode;
}) {
  const room = useRoom();
  const color = useBubbleColor(mine);
  const pointed = !bare && last;
  return (
    <View
      style={[
        styles.bubble,
        { maxWidth: room.text },
        framed && styles.framed,
        full && styles.full,
        bare ? styles.bare : { backgroundColor: color },
      ]}
    >
      {pointed && <Tail mine={mine} color={color} />}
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
        <Text variant="small" tone={tone}>
          Editada
        </Text>
      )}
      {message.origin === 'AI' && (
        <View style={styles.ai}>
          <Text variant="small" tone={tone}>
            IA
          </Text>
          <Glyph name="assistant" size={11} color={light ? colors.inverse : colors.primary} />
        </View>
      )}
      <Text variant="small" tone={tone}>
        {hour(message.sentAt)}
      </Text>
      {status && (
        <StatusSign
          status={status}
          height={10}
          color={light && STATUS[status].color === colors.muted ? colors.inverse : STATUS[status].color}
        />
      )}
    </View>
  );
}

/** Cópia invisível da hora no fim do texto: guarda o lugar dela na última linha, ou abre outra se não couber. */
const MetaSpace = ({ text }: { text: string }) => (
  <Text variant="small" style={styles.invisible}>
    {` ${text.replace(/ /g, '\u00A0')}`}
  </Text>
);
/** O lugar do visto, na letra da hora. */
const SIGN_ROOM = '\u00A0'.repeat(6);
/** O lugar da marca do Orvya IA, antes da hora. */
const AI_ROOM = `IA${'\u00A0'.repeat(6)}`;
const metaText = (message: Message) =>
  `\u00A0\u00A0${message.edited ? 'Editada ' : ''}${message.origin === 'AI' ? AI_ROOM : ''}${hour(message.sentAt)}${statusOf(message) ? SIGN_ROOM : ''}`;

/** Linha pequena acima do conteúdo: quem escreveu ou "Encaminhada". */
function Above({
  icon,
  children,
  forwarded,
  color,
  phone,
}: {
  icon?: 'mobile' | 'forward-full';
  children: string;
  forwarded?: boolean;
  /** Num grupo, a de quem escreveu. */
  color?: Color;
  /** Num grupo, o telefone de quem não está salvo. */
  phone?: string | null;
}) {
  return (
    <View style={styles.above}>
      {icon && <Icon name={icon} size="small" color={colors.muted} />}
      <Text
        variant={forwarded ? 'body' : color ? 'strong' : 'smallStrong'}
        tone="muted"
        numberOfLines={1}
        style={[styles.shrink, forwarded && styles.italic, !!color && { color }]}
      >
        {children}
      </Text>
      {!!phone && (
        <Text variant="small" tone="muted" numberOfLines={1} style={styles.phone}>
          {phone}
        </Text>
      )}
    </View>
  );
}

export interface BubbleProps {
  message: Message;
  conversationId: string;
  contact: AvatarOf;
  contactName: string;
  /** Começa uma sequência: leva o nome de quem respondeu. */
  first: boolean;
  /** Termina a sequência: leva a ponta do balão. */
  last: boolean;
  /** Dá para transcrever: há o recurso, a pessoa pode escrever e o processo não corre em segredo. */
  transcription: boolean;
  /** Chegou enquanto ninguém via a conversa: o áudio aparece como não ouvido. */
  fresh?: boolean;
  onOpenMedia: (message: Message, from?: Rect) => void;
  onOpenQuote?: (id: string) => void;
}

/** Uma mensagem: a do cliente à esquerda, a do escritório à direita. */
export function MessageBubble({
  message,
  conversationId,
  contact,
  contactName,
  first,
  last,
  transcription,
  fresh,
  onOpenMedia,
  onOpenQuote,
}: BubbleProps) {
  const { media } = useRoom();
  const inside = media - FRAME * 2;
  const [photo, setPhoto] = useState(() => knownSize(message.id));
  const box = photoBox(photo, media);
  const mine = message.direction === 'OUT';
  const color = useBubbleColor(mine);
  const sender = senderOf(message);
  const ready = message.media?.status === 'READY' && !message.revoked;
  const sound = isSound(message.type);
  const sticker = message.type === 'sticker' && ready;
  const visual = (message.type === 'image' || message.type === 'video') && ready;
  const file = ready && !sound && !sticker && !visual;
  /** A largura da foto ou do cartão do documento, que o nome e a legenda acompanham. */
  const fitted = visual ? { width: box.width } : file ? { width: inside } : null;
  const unsupported = message.type === 'unsupported' && !message.revoked;
  const body = message.type !== 'contacts' && !message.revoked && message.body ? message.body : null;
  const { latitude, longitude, contacts, forwarded } = message.payload ?? {};
  const place = message.type === 'location' && !message.revoked && latitude !== undefined;
  // Onde a hora entra: na última linha do texto, por cima da foto sem legenda, ao lado da duração do áudio ou numa linha dela.
  const inText = !!body || message.revoked || unsupported || (sound && !!message.transcript);
  const over = visual && !body;
  const audioMeta = sound && ready && !message.transcript;
  const end = <MetaSpace text={metaText(message)} />;
  // As do Orvya IA se reconhecem pela marca ao lado da hora.
  const signed = !!sender && first && !sticker && message.origin !== 'AI';
  const relayed = !!forwarded && !message.revoked;
  const headed = signed || relayed || !!message.replyTo;
  return (
    <Shell mine={mine} last={last} bare={sticker} framed={file} full={visual}>
      {headed && (
        <View
          style={[
            styles.head,
            file && styles.headFramed,
            visual && styles.headFull,
            fitted,
            sticker && [styles.plate, { backgroundColor: color }],
          ]}
        >
          {signed && (
            <Above
              icon={message.origin === 'PHONE' ? 'mobile' : undefined}
              color={!mine && message.authorId ? nameColorOf(message.authorId) : undefined}
              phone={mine ? null : message.authorPhone}
            >
              {sender}
            </Above>
          )}
          {relayed && (
            <Above icon="forward-full" forwarded>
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
        </View>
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
        <View
          style={
            sound &&
            ready && [styles.sound, { width: media - space.md * 2 }, !message.transcript && styles.soundEnd]
          }
        >
          <MessageMedia
            message={message}
            conversationId={conversationId}
            contact={contact}
            box={box}
            corners={cornersOf(headed, !!body)}
            width={inside}
            fresh={fresh}
            meta={audioMeta && <Meta message={message} />}
            onMeasure={setPhoto}
            onOpen={(from) => onOpenMedia(message, from)}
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
          <View
            key={index}
            style={[styles.contact, { width: media - space.md * 2 }, index > 0 && styles.nextContact]}
          >
            <Avatar name={name || null} size={46} />
            <View style={styles.shrink}>
              <Text variant="heading">{name || 'Contato'}</Text>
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
        <View style={[file && styles.caption, visual && styles.captionFull, fitted]}>
          <FormattedText text={body} end={end} mentions={message.mentions} />
        </View>
      )}
      {sound && !message.revoked && (
        <Transcript message={message} conversationId={conversationId} available={transcription} end={end} />
      )}
      {!audioMeta && (
        <View
          pointerEvents="none"
          style={[
            over ? styles.metaOver : inText ? styles.metaCorner : file ? styles.metaFramed : styles.metaLine,
            sticker && [styles.timePlate, { backgroundColor: color }],
          ]}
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
      <Text variant="small" tone="muted" style={styles.ask}>
        Transcrevendo…
      </Text>
    );
  if (!available) return null;
  if (ask.isPending) return <ActivityIndicator size="small" color={colors.muted} style={styles.start} />;
  return (
    <Text
      variant="small"
      tone="primary"
      accessibilityRole="button"
      onPress={() => ask.mutate()}
      style={styles.ask}
    >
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
  // Num grupo, a API diz quem reagiu e com o quê.
  const { reactors } = message;
  const all = reactors?.length ? reactors.map(({ emoji }) => emoji) : [theirs, ours].filter(Boolean);
  if (!all.length) return null;
  const spoken = reactors?.length
    ? reactors.map(({ name, emoji }) => `${name} ${emoji}`)
    : [theirs && `${contactName} ${theirs}`, ours && `escritório ${ours}`].filter(Boolean);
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
  last,
  contactName,
  onRetry,
  onDismiss,
}: {
  item: Outgoing;
  last: boolean;
  contactName: string;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const { media } = useRoom();
  const inside = media - FRAME * 2;
  const me = useMe();
  const [photo, setPhoto] = useState<{ width: number; height: number }>();
  const box = photoBox(photo, media);
  const failed = item.state === 'failed';
  const label = item.kind === 'text' ? item.attachmentName : item.kind === 'forward' ? item.label : null;
  const file = item.kind === 'file' ? item.file : null;
  const picture = !!file?.mime.startsWith('image/');
  const video = !!file?.mime.startsWith('video/');
  const visual = picture || video;
  const document = (!!file && !visual) || item.kind === 'document';
  const fitted = visual ? { width: box.width } : document ? { width: inside } : null;
  const body = item.kind === 'voice' ? '' : item.body;
  const over = visual && !body;
  const time = hour(item.createdAt);
  const headed = item.kind === 'forward' || !!item.replyTo;
  const sign = (
    <View style={styles.meta}>
      <Text variant="small" tone={over ? 'inverse' : 'muted'}>
        {time}
      </Text>
      <View accessible accessibilityRole="image" accessibilityLabel={failed ? 'Não enviada' : 'Enviando'}>
        <StatusSign
          status={failed ? 'FAILED' : 'SENDING'}
          height={10}
          color={!failed && over ? colors.inverse : undefined}
        />
      </View>
    </View>
  );
  return (
    <View style={styles.pending}>
      <View>
        <Shell mine last={last} framed={document} full={visual}>
          {headed && (
            <View style={[styles.head, document && styles.headFramed, visual && styles.headFull, fitted]}>
              {item.kind === 'forward' && (
                <Above icon="forward-full" forwarded>
                  Encaminhada
                </Above>
              )}
              {item.replyTo && (
                <View style={styles.quote}>
                  <Quote quoted={item.replyTo} contactName={contactName} />
                </View>
              )}
            </View>
          )}
          {file && visual && (
            <View style={[styles.outgoing, box, cornersOf(headed, !!body)]}>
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
              {over && picture && <PhotoFoot />}
              {!failed && !video && <ActivityIndicator color={colors.inverse} />}
            </View>
          )}
          {file && !visual && (
            <FileBlock
              id={file.uri}
              name={file.name}
              mime={file.mime}
              size={file.size}
              source={{ uri: file.uri }}
              width={inside}
            />
          )}
          {item.kind === 'document' && (
            <FileBlock id={item.clientId} name={item.name} size={item.size} width={inside} />
          )}
          {item.kind === 'voice' && (
            <View style={[styles.sound, styles.soundEnd, { width: media - space.md * 2 }]}>
              <AudioStrip
                id={item.clientId}
                sound={{ uri: item.file.uri, seconds: item.seconds, bars: item.bars ?? null }}
                load={() =>
                  Promise.resolve({
                    uri: item.file.uri,
                    seconds: item.seconds,
                    bars: item.bars ?? null,
                  })
                }
                label="Mensagem de voz"
                accent={colors.strong}
                avatar={<Avatar size={SPEAKER} name={me.user.name} />}
                meta={sign}
              />
            </View>
          )}
          {!!label && (
            <View style={styles.place}>
              <Icon name="paperclip" size="small" color={colors.muted} />
              <Text style={styles.shrink}>{label}</Text>
            </View>
          )}
          {!!body && (
            <View style={[document && styles.caption, visual && styles.captionFull, fitted]}>
              <FormattedText text={body} end={<MetaSpace text={`\u00A0\u00A0${time}${SIGN_ROOM}`} />} />
            </View>
          )}
          {item.kind !== 'voice' && (
            <View
              pointerEvents="none"
              style={
                over
                  ? styles.metaOver
                  : body
                    ? styles.metaCorner
                    : document
                      ? styles.metaFramed
                      : styles.metaLine
              }
            >
              {sign}
            </View>
          )}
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
    paddingTop: 7,
    paddingBottom: FOOT,
    gap: space.xs,
    borderRadius: CORNER,
    borderCurve: 'continuous',
  },
  // Os mesmos nomes do balão de texto: um `padding` só não venceria os dois de lá.
  framed: { paddingHorizontal: FRAME, paddingTop: FRAME, paddingBottom: FRAME },
  full: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 },
  bare: { paddingHorizontal: 0 },
  tail: { position: 'absolute', bottom: 0 },
  tailMine: { right: -5 },
  tailTheirs: { left: -5, transform: [{ scaleX: -1 }] },
  above: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  shrink: { flexShrink: 1 },
  phone: { flexShrink: 1, marginLeft: 'auto', paddingLeft: space.sm },
  italic: { fontStyle: 'italic' },
  head: { gap: space.xs },
  // O respiro do balão de texto, descontada a moldura.
  headFramed: { paddingHorizontal: space.md - FRAME, paddingTop: 7 - FRAME },
  headFull: { paddingHorizontal: space.md, paddingTop: 7 },
  // As ondas ficam pouco acima do meio do balão, e a duração, na altura da hora dos outros.
  sound: { marginTop: 9 },
  soundEnd: { marginBottom: META_FOOT - FOOT },
  ask: { paddingTop: 6 },
  // A figurinha não tem balão: o que vem junto dela ganha um fundo, para se ler sobre o da conversa.
  plate: {
    paddingHorizontal: space.md,
    paddingVertical: 7,
    borderRadius: CORNER,
    borderCurve: 'continuous',
  },
  timePlate: { paddingHorizontal: space.sm, paddingVertical: 3, borderRadius: 11 },
  quote: { marginHorizontal: -space.xs, marginTop: -1 },
  revoked: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  place: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 32 },
  contact: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 54 },
  nextContact: { borderTopWidth: hairline, borderTopColor: colors.border },
  caption: { paddingHorizontal: space.md - FRAME, paddingBottom: FOOT - FRAME },
  captionFull: { paddingHorizontal: space.md, paddingBottom: FOOT },
  transcript: { paddingTop: 2 },
  start: { alignSelf: 'flex-start' },
  invisible: { color: 'transparent' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  ai: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  // Mais baixa que a última linha do texto, como no WhatsApp.
  metaCorner: { position: 'absolute', right: space.md, bottom: META_FOOT },
  metaLine: { alignSelf: 'flex-end', marginBottom: META_FOOT - FOOT },
  metaFramed: { alignSelf: 'flex-end', marginTop: -1, marginRight: space.md - FRAME },
  metaOver: { position: 'absolute', right: space.md, bottom: 8 },
  reactions: {
    minHeight: 26,
    justifyContent: 'center',
    marginTop: -7,
    // Livre da ponta do balão.
    marginHorizontal: space.lg,
    paddingHorizontal: 7,
    borderRadius: 13,
    borderWidth: hairline,
    borderColor: colors.border,
    backgroundColor: colors.raised,
  },
  failure: { maxWidth: 320, paddingTop: 2, paddingHorizontal: space.xs },
  pending: { alignItems: 'flex-end' },
  outgoing: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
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
