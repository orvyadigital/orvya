import { fileSize } from '@orvya/shared/whatsapp';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { FileTypeIcon } from '@/components/FileTypeIcon';
import { Glyph, Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api, authenticatedSource } from '@/lib/api';
import { openFile } from '@/lib/files';
import { plural } from '@/lib/format';
import { alpha, colors, gradient, radius, space } from '@/theme';
import { keys } from './api';
import { AudioStrip, SPEAKER } from './AudioStrip';
import { ContactAvatar, PersonAvatar, type AvatarOf } from './ContactAvatar';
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
import type { Message } from './types';
import { hasCover, usePdfCover } from './usePdfCover';

/** Extensão do arquivo, como o WhatsApp mostra ("PDF"). */
const kindOf = (name: string | null | undefined) => /\.([a-z0-9]{2,5})$/i.exec(name ?? '')?.[1].toUpperCase();

/** Miolo do cartão de documento: o ícone do tipo, o nome em até duas linhas e, embaixo, o tipo e o tamanho. */
export function FileCard({
  name,
  mime,
  size,
  pages,
  end,
}: {
  name: string;
  mime?: string | null;
  size: number | null | undefined;
  /** Quantas páginas tem, quando se sabe. */
  pages?: number | null;
  end?: ReactNode;
}) {
  return (
    <View style={styles.file}>
      <FileTypeIcon name={name} mime={mime} size={32} />
      <View style={styles.fileText}>
        <Text numberOfLines={2}>{name}</Text>
        <Text variant="small" tone="muted">
          {[!!pages && plural(pages, 'página', 'páginas'), size != null && fileSize(size), kindOf(name)]
            .filter(Boolean)
            .join(' • ')}
        </Text>
      </View>
      {end}
    </View>
  );
}

/** Botão de tocar por cima de um vídeo. */
export const PlayMark = ({ side = 52 }: { side?: number }) => (
  <View style={[styles.playMark, { width: side, height: side, borderRadius: side / 2 }]}>
    <Glyph name="play" size={side * 0.46} color={colors.inverse} />
  </View>
);

/** O pé escurecido da foto sem legenda, para a hora em branco se ler sobre qualquer imagem. */
export const PhotoFoot = () => <View pointerEvents="none" style={styles.foot} />;

/**
 * Quem falou, ao lado do áudio: a foto do contato, as iniciais da pessoa do grupo ou do escritório ou o ícone de onde veio. O
 * microfone fica do lado das ondas, que no áudio recebido vêm antes da foto.
 */
function Speaker({ message, contact }: { message: Message; contact: AvatarOf }) {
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
        <Icon
          name="microphone"
          size="small"
          color={message.status === 'PLAYED' ? colors.link : colors.muted}
        />
      </View>
    </View>
  );
}

interface PictureProps {
  message: Message;
  /** Medida da foto ou do vídeo no balão. */
  box: { width: number; height: number };
  /** Cantos da foto ou do vídeo, que dependem do que mais há no balão. */
  corners: ViewStyle;
  /** A medida verdadeira da foto, que só se sabe quando ela chega. */
  onMeasure: (size: { width: number; height: number }) => void;
  /** Abre a foto ou o vídeo na tela inteira. */
  onOpen: () => void;
}

/** Foto, figurinha, vídeo, áudio ou documento de uma mensagem, com o que falta para ele chegar. */
export function MessageMedia({
  conversationId,
  contact,
  meta,
  ...picture
}: PictureProps & {
  conversationId: string;
  contact: AvatarOf;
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
  if (isSound(message.type)) return <Voice message={message} contact={contact} meta={meta} />;
  if (message.type === 'video')
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Ver vídeo${media.size ? ` (${fileSize(media.size)})` : ''}`}
        onPress={onOpen}
        style={[styles.video, box, corners]}
      >
        <PlayMark />
        <View style={styles.videoInfo}>
          <Icon name="video" size="small" color={colors.inverse} />
          {!!media.size && (
            <Text variant="tiny" tone="inverse">
              {fileSize(media.size)}
            </Text>
          )}
        </View>
      </Pressable>
    );
  return (
    <DocumentCard
      message={message}
      width={box.width - space.md * 2}
      busy={open.isPending}
      onPress={() => open.mutate()}
    />
  );
}
/** Documento no balão, como no WhatsApp: o PDF mostra o alto da primeira página em cima do nome. */
function DocumentCard({
  message,
  width,
  busy,
  onPress,
}: {
  message: Message;
  width: number;
  busy: boolean;
  onPress: () => void;
}) {
  const media = message.media!;
  const name = media.name ?? mediaLabel(message.type);
  const covered = hasCover(media.name, media.mime, media.size);
  const cover = usePdfCover(message.id, covered ? { request: mediaRequest(message) } : null);
  const [broken, setBroken] = useState(false);
  const pages = cover.data?.pages;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Abrir ${name}`}
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [covered && [styles.document, { width }], pressed && styles.pressed]}
    >
      {covered && !broken && !cover.error && (
        <View style={styles.cover}>
          {cover.data && (
            <Image
              source={cover.data.uri}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              contentPosition="top"
              cachePolicy="memory"
              onError={() => setBroken(true)}
            />
          )}
        </View>
      )}
      <FileCard
        name={name}
        mime={media.mime}
        size={media.size}
        pages={pages}
        end={busy && <ActivityIndicator size="small" color={colors.muted} />}
      />
    </Pressable>
  );
}

function Photo({ message, box, corners, onMeasure, onOpen }: PictureProps) {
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
      accessibilityRole="imagebutton"
      accessibilityLabel={message.body ? `${label}: ${message.body}` : label}
      onPress={onOpen}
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

function Voice({ message, contact, meta }: { message: Message; contact: AvatarOf; meta?: ReactNode }) {
  const client = useQueryClient();
  const sound = useSound(message);
  return (
    <AudioStrip
      id={message.id}
      sound={sound.data}
      load={() => client.fetchQuery(soundQuery(message))}
      label={mediaLabel(message.type)}
      avatar={<Speaker message={message} contact={contact} />}
      avatarEnd={message.direction === 'IN'}
      meta={meta}
    />
  );
}

const styles = StyleSheet.create({
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 56,
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
    borderRadius: radius.control,
    borderCurve: 'continuous',
    backgroundColor: colors.neutral,
  },
  fileText: { flex: 1, minWidth: 0 },
  document: {
    overflow: 'hidden',
    borderRadius: radius.control,
    borderCurve: 'continuous',
  },
  // O papel é branco nos dois temas.
  cover: { height: 132, overflow: 'hidden', backgroundColor: colors.inverse },
  pressed: { opacity: 0.6 },
  problem: { gap: space.sm, alignItems: 'flex-start', paddingVertical: space.xs },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  // Opaco: no iPhone, a foto sozinha fica direto no fundo desenhado da conversa.
  photo: { overflow: 'hidden', borderCurve: 'continuous', backgroundColor: colors.avatar },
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
  mic: { position: 'absolute', bottom: -4 },
  micBefore: { left: -6 },
  micAfter: { right: -6 },
});
