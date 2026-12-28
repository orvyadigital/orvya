import { fileSize } from '@orvya/shared/whatsapp';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Avatar } from '@/components/Avatar';
import { Button } from '@/components/Button';
import { FileTypeIcon } from '@/components/FileTypeIcon';
import { Glyph, Icon } from '@/components/Icon';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api, authenticatedSource } from '@/lib/api';
import { openFile } from '@/lib/files';
import { alpha, colors, space } from '@/theme';
import { keys } from './api';
import { AudioStrip } from './AudioStrip';
import { ContactAvatar, type AvatarOf } from './ContactAvatar';
import {
  isPicture,
  isSound,
  knownSize,
  mediaLabel,
  mediaPath,
  mediaRequest,
  photoBox,
  rememberSize,
  soundQuery,
  useSound,
} from './media';
import type { Message } from './types';

/** Extensão do arquivo, como o WhatsApp mostra ("PDF"). */
const kindOf = (name: string | null | undefined) => /\.([a-z0-9]{2,5})$/i.exec(name ?? '')?.[1].toUpperCase();

/** Miolo do cartão de documento: o ícone do tipo, o nome em até duas linhas e, embaixo, o tipo e o tamanho. */
export function FileCard({
  name,
  mime,
  size,
  end,
}: {
  name: string;
  mime?: string | null;
  size: number | null | undefined;
  end?: ReactNode;
}) {
  return (
    <View style={styles.file}>
      <FileTypeIcon name={name} mime={mime} size={32} />
      <View style={styles.fileText}>
        <Text numberOfLines={2}>{name}</Text>
        <Text variant="small" tone="muted">
          {[kindOf(name), size != null && fileSize(size)].filter(Boolean).join(' • ')}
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

/** Quem falou, ao lado do áudio: a foto do contato, as iniciais da pessoa do grupo ou do escritório ou o ícone de onde veio. */
function Speaker({ message, contact }: { message: Message; contact: AvatarOf }) {
  return (
    <View>
      {message.direction === 'IN' && message.author ? (
        <Avatar size={42} name={message.author} />
      ) : message.direction === 'IN' ? (
        <ContactAvatar conversation={contact} size={42} />
      ) : (
        <Avatar
          size={42}
          name={message.sentBy}
          icon={message.origin === 'AI' ? 'assistant' : message.sentBy ? undefined : 'mobile'}
        />
      )}
      <View style={styles.mic}>
        <Icon
          name="microphone"
          size="small"
          color={message.status === 'PLAYED' ? colors.link : colors.muted}
        />
      </View>
    </View>
  );
}

/** Foto, figurinha, vídeo, áudio ou documento de uma mensagem, com o que falta para ele chegar. */
export function MessageMedia({
  message,
  conversationId,
  contact,
  room,
  meta,
  onOpen,
}: {
  message: Message;
  conversationId: string;
  contact: AvatarOf;
  /** Largura para a foto. */
  room: number;
  /** No áudio, a hora fica na linha da duração. */
  meta?: ReactNode;
  /** Abre a foto ou o vídeo na tela inteira. */
  onOpen: () => void;
}) {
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
  if (isPicture(message.type)) return <Photo message={message} room={room} onOpen={onOpen} />;
  if (isSound(message.type)) return <Voice message={message} contact={contact} meta={meta} />;
  if (message.type === 'video')
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Ver vídeo${media.size ? ` (${fileSize(media.size)})` : ''}`}
        onPress={onOpen}
        style={[styles.video, photoBox(undefined, room)]}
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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Abrir ${media.name ?? label}`}
      accessibilityState={{ busy: open.isPending }}
      disabled={open.isPending}
      onPress={() => open.mutate()}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <FileCard
        name={media.name ?? label}
        mime={media.mime}
        size={media.size}
        end={open.isPending && <ActivityIndicator size="small" color={colors.muted} />}
      />
    </Pressable>
  );
}

function Photo({ message, room, onOpen }: { message: Message; room: number; onOpen: () => void }) {
  const sticker = message.type === 'sticker';
  const label = mediaLabel(message.type);
  const [size, setSize] = useState(() => knownSize(message.id));
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const box = sticker ? { width: 150, height: 150 } : photoBox(size, room);
  if (state === 'failed')
    return (
      <View style={styles.problem}>
        <Text tone="muted">{`${label} não carregou.`}</Text>
        <Button size="sm" variant="neutral" title="Tentar de novo" onPress={() => setState('loading')} />
      </View>
    );
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={message.body ? `${label}: ${message.body}` : label}
      onPress={onOpen}
      style={[box, !sticker && styles.photo]}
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
          setSize({ width, height });
          setState('ready');
        }}
        onError={() => setState('failed')}
      />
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
    borderRadius: 10,
    borderCurve: 'continuous',
    backgroundColor: colors.neutral,
  },
  fileText: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  problem: { gap: space.sm, alignItems: 'flex-start', paddingVertical: space.xs },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs },
  photo: {
    overflow: 'hidden',
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: colors.neutral,
  },
  video: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 14,
    borderCurve: 'continuous',
    backgroundColor: colors.gray,
  },
  playMark: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: alpha('#000000', 0.45),
  },
  videoInfo: {
    position: 'absolute',
    left: space.sm,
    bottom: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
  },
  mic: { position: 'absolute', right: -6, bottom: -4 },
});
