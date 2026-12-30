import { fileSize } from '@orvya/shared/whatsapp';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { Glyph, Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api, authenticatedSource } from '@/lib/api';
import { openFile } from '@/lib/files';
import { plural } from '@/lib/format';
import { alpha, colors, gradient, space, type Color } from '@/theme';
import { keys } from './api';
import { AudioStrip, SPEAKER } from './AudioStrip';
import { ContactAvatar, PersonAvatar, type AvatarOf } from './ContactAvatar';
import { extensionOf, FileBadge } from './FileBadge';
import {
  isPicture,
  isSound,
  mediaLabel,
  mediaPath,
  mediaRequest,
  rememberSize,
  soundQuery,
  useSound,
} from './media';
import type { Rect } from './MessageFocus';
import { useHeard } from './playback';
import type { Message } from './types';
import { hasCover, usePdfCover } from './usePdfCover';

/** Cantos do cartão do documento, dentro da moldura do balão. */
export const INNER = 16;

/**
 * Documento no balão, como no WhatsApp: um cartão com o alto da primeira página do PDF, a folha na cor do tipo, o nome em até
 * duas linhas e, embaixo, as páginas, o tamanho e a extensão. O PDF sem prévia guarda o lugar dela.
 */
export function FileBlock({
  id,
  name,
  mime,
  size,
  source,
  width,
  busy,
  onPress,
}: {
  id: string;
  name: string;
  mime?: string | null;
  size: number | null | undefined;
  /** De onde vem a prévia do PDF. Sem ela, só o nome. */
  source?: Parameters<typeof usePdfCover>[1];
  width: number;
  busy?: boolean;
  onPress?: () => void;
}) {
  const covered = !!source && hasCover(name, mime, size);
  const cover = usePdfCover(id, covered ? source : null);
  const [broken, setBroken] = useState(false);
  const pages = cover.data?.pages;
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `Abrir ${name}` : name}
      accessibilityState={{ busy: !!busy }}
      disabled={busy || !onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.document, { width }, pressed && styles.pressed]}
    >
      {covered && (
        <View style={styles.cover}>
          {cover.data && !broken && (
            <Image
              source={cover.data.uri}
              style={[StyleSheet.absoluteFill, styles.paper]}
              contentFit="cover"
              contentPosition="top"
              cachePolicy="memory"
              transition={120}
              onError={() => setBroken(true)}
            />
          )}
        </View>
      )}
      <View style={styles.file}>
        <FileBadge name={name} mime={mime} />
        <View style={styles.fileText}>
          <Text variant="input" numberOfLines={2}>
            {name}
          </Text>
          <Text variant="small" tone="muted" numberOfLines={1}>
            {[
              !!pages && plural(pages, 'página', 'páginas'),
              size != null && fileSize(size),
              extensionOf(name)?.toLowerCase(),
            ]
              .filter(Boolean)
              .join(' • ')}
          </Text>
        </View>
        {busy && <ActivityIndicator size="small" color={colors.muted} />}
      </View>
    </Pressable>
  );
}

/** Botão de tocar por cima de um vídeo. */
export const PlayMark = ({ side = 52 }: { side?: number }) => (
  <View style={[styles.playMark, { width: side, height: side, borderRadius: side / 2 }]}>
    <Glyph name="play-full" size={side * 0.5} color={colors.inverse} />
  </View>
);

/** O microfone na borda da foto de quem falou. */
const MIC = 20;

/** O pé escurecido da foto sem legenda, para a hora em branco se ler sobre qualquer imagem. */
export const PhotoFoot = () => <View pointerEvents="none" style={styles.foot} />;

/**
 * Quem falou, ao lado do áudio: a foto do contato, as iniciais da pessoa do grupo ou do escritório ou o ícone de onde veio. O
 * microfone fica do lado das ondas, que no áudio recebido vêm antes da foto.
 */
function Speaker({ message, contact, mic }: { message: Message; contact: AvatarOf; mic: Color }) {
  const received = message.direction === 'IN';
  return (
    <View>
      {received && message.author ? (
        message.authorId ? (
          <PersonAvatar id={message.authorId} name={message.author} size={SPEAKER} />
        ) : (
          <Avatar size={SPEAKER} name={message.author} />
        )
      ) : received ? (
        <ContactAvatar conversation={contact} size={SPEAKER} />
      ) : (
        <Avatar
          size={SPEAKER}
          name={message.sentBy}
          icon={message.origin === 'AI' ? 'assistant' : message.sentBy ? undefined : 'mobile'}
        />
      )}
      <View style={[styles.mic, received ? styles.micBefore : styles.micAfter]}>
        <Glyph name="kind-voice" size={MIC} color={mic} />
      </View>
    </View>
  );
}

interface PictureProps {
  message: Message;
  /** Medida da foto ou do vídeo no balão. */
  box: { width: number; height: number };
  /** Cantos dela, que acompanham os do balão. */
  corners: ViewStyle;
  /** A medida verdadeira da foto, que só se sabe quando ela chega. */
  onMeasure: (size: { width: number; height: number }) => void;
  /** Abre a foto ou o vídeo na tela inteira. A foto diz onde está, para crescer a partir dali. */
  onOpen: (from?: Rect) => void;
}

/** Foto, figurinha, vídeo, áudio ou documento de uma mensagem, com o que falta para ele chegar. */
export function MessageMedia({
  conversationId,
  contact,
  width,
  fresh,
  meta,
  ...picture
}: PictureProps & {
  conversationId: string;
  contact: AvatarOf;
  /** Largura do cartão de um documento. */
  width: number;
  /** Chegou enquanto ninguém via a conversa: o áudio ainda não foi ouvido. */
  fresh?: boolean;
  /** No áudio, a hora fica na linha da duração. */
  meta?: ReactNode;
}) {
  const { message, box, corners, onOpen } = picture;
  const client = useQueryClient();
  const toast = useToast();
  const media = message.media!;
  const label = mediaLabel(message.type);
  const retry = useMutation({
    mutationFn: () => api.post(`${mediaPath(message.id)}/retry`),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.messages(conversationId) }),
    onError: (error) => void toast.error(error),
  });
  const open = useMutation({
    mutationFn: () => openFile(mediaRequest(message)),
    onError: (error) => void toast.error(error),
  });

  if (media.status === 'EXPIRED')
    return (
      <Text tone="muted">
        {/* `media`: mídia do histórico com mais de 14 dias, que a Meta não entrega. */}
        {message.type === 'media'
          ? 'Mídia antiga: disponível só no celular.'
          : `${label}: o arquivo não está mais disponível no WhatsApp.`}
      </Text>
    );
  if (media.status === 'FAILED')
    return (
      <View style={styles.problem}>
        <Text tone="muted">
          {media.onDemand ? `${label} no celular.` : 'Não foi possível baixar o arquivo.'}
        </Text>
        <Button
          size="sm"
          variant="neutral"
          title={media.onDemand ? 'Baixar' : 'Tentar de novo'}
          loading={retry.isPending}
          onPress={() => retry.mutate()}
        />
      </View>
    );
  if (media.status === 'PENDING')
    return (
      <View style={styles.waiting}>
        <ActivityIndicator size="small" color={colors.muted} />
        <Text tone="muted">{`Recebendo ${label.toLowerCase()}…`}</Text>
      </View>
    );
  if (isPicture(message.type)) return <Photo {...picture} />;
  if (isSound(message.type)) return <Voice message={message} contact={contact} fresh={!!fresh} meta={meta} />;
  if (message.type === 'video')
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Ver vídeo${media.size ? ` (${fileSize(media.size)})` : ''}`}
        onPress={() => onOpen()}
        style={[styles.video, box, corners]}
      >
        <PlayMark />
        <View style={styles.videoInfo}>
          <Icon name="kind-video" size="small" color={colors.inverse} />
          {!!media.size && (
            <Text variant="tiny" tone="inverse">
              {fileSize(media.size)}
            </Text>
          )}
        </View>
      </Pressable>
    );
  return (
    <FileBlock
      id={message.id}
      name={media.name ?? label}
      mime={media.mime}
      size={media.size}
      source={{ request: mediaRequest(message) }}
      width={width}
      busy={open.isPending}
      onPress={() => open.mutate()}
    />
  );
}

function Photo({ message, box, corners, onMeasure, onOpen }: PictureProps) {
  const frame = useRef<ComponentRef<typeof View>>(null);
  const sticker = message.type === 'sticker';
  const label = mediaLabel(message.type);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const shape = sticker ? styles.sticker : [styles.photo, box, corners];
  if (state === 'failed')
    return (
      <View style={[shape, styles.broken]}>
        <Text tone="muted" align="center">{`${label} não carregou.`}</Text>
        <Button size="sm" variant="neutral" title="Tentar de novo" onPress={() => setState('loading')} />
      </View>
    );
  return (
    <Pressable
      ref={frame}
      accessibilityRole="imagebutton"
      accessibilityLabel={message.body ? `${label}: ${message.body}` : label}
      onPress={() => frame.current?.measureInWindow((x, y, width, height) => onOpen({ x, y, width, height }))}
      style={shape}
    >
      <Image
        source={authenticatedSource(mediaPath(message.id))}
        style={StyleSheet.absoluteFill}
        contentFit={sticker ? 'contain' : 'cover'}
        // Só na memória: nada do escritório fica gravado no aparelho.
        cachePolicy="memory"
        recyclingKey={message.id}
        transition={120}
        onLoad={({ source: { width, height } }) => {
          rememberSize(message.id, width, height);
          onMeasure({ width, height });
          setState('ready');
        }}
        onError={() => setState('failed')}
      />
      {!sticker && !message.body && <PhotoFoot />}
      {state === 'loading' && <ActivityIndicator color={colors.muted} style={StyleSheet.absoluteFill} />}
    </Pressable>
  );
}

function Voice({
  message,
  contact,
  fresh,
  meta,
}: {
  message: Message;
  contact: AvatarOf;
  fresh: boolean;
  meta?: ReactNode;
}) {
  const client = useQueryClient();
  const heard = useHeard(message.id);
  // Azul: no recebido, ainda falta ouvir; no enviado, a pessoa já ouviu.
  const blue = message.direction === 'IN' ? fresh && !heard : message.status === 'PLAYED';
  const sound = useSound(message);
  return (
    <AudioStrip
      id={message.id}
      sound={sound.data}
      load={() => client.fetchQuery(soundQuery(message))}
      label={mediaLabel(message.type)}
      avatar={<Speaker message={message} contact={contact} mic={blue ? colors.link : colors.muted} />}
      accent={blue ? colors.link : message.direction === 'IN' ? colors.muted : colors.strong}
      avatarEnd={message.direction === 'IN'}
      meta={meta}
    />
  );
}

const styles = StyleSheet.create({
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 60,
    paddingHorizontal: space.md,
    paddingVertical: 10,
  },
  fileText: { flex: 1, minWidth: 0 },
  document: {
    overflow: 'hidden',
    borderRadius: INNER,
    borderCurve: 'continuous',
    backgroundColor: colors.neutral,
  },
  cover: { height: 104, overflow: 'hidden' },
  // O papel é branco nos dois temas.
  paper: { backgroundColor: colors.inverse },
  pressed: { opacity: 0.6 },
  problem: { gap: space.sm, alignItems: 'flex-start', paddingVertical: space.xs },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  photo: {
    overflow: 'hidden',
    borderCurve: 'continuous',
    backgroundColor: colors.avatar,
  },
  foot: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 52,
    ...gradient('to top', alpha(colors.media, 0.55), alpha(colors.media, 0)),
  },
  sticker: { width: 150, height: 150 },
  broken: { alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.sm },
  video: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderCurve: 'continuous',
    backgroundColor: colors.gray,
  },
  playMark: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: alpha(colors.media, 0.45),
  },
  videoInfo: {
    position: 'absolute',
    left: space.md,
    bottom: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  // No meio da borda da foto.
  mic: { position: 'absolute', bottom: 0 },
  micBefore: { left: -MIC / 2 },
  micAfter: { right: -MIC / 2 },
});
