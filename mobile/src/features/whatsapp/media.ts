import { MEDIA_LABEL } from '@orvya/shared/whatsapp';
import { useQuery } from '@tanstack/react-query';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { derivedFile, localFile, type FileRequest } from '@/lib/files';
import { oggOpusToCaf, oggVoice } from './caf';
import type { Message } from './types';

export const mediaPath = (messageId: string) => `/whatsapp/messages/${messageId}/media`;

export const mediaLabel = (type: string) => MEDIA_LABEL[type] ?? 'Arquivo';

/** O arquivo de uma mensagem, para abrir, tocar ou compartilhar. */
export const mediaRequest = (message: Pick<Message, 'id' | 'type' | 'media'>): FileRequest => ({
  path: mediaPath(message.id),
  name: message.media?.name ?? mediaLabel(message.type),
  title: message.media?.name ?? mediaLabel(message.type),
});

export const isPicture = (type: string) => type === 'image' || type === 'sticker';
export const isSound = (type: string) => type === 'voice' || type === 'audio';

/** Acima disso, o áudio só é baixado quando a pessoa toca nele. */
const AUTO_DOWNLOAD = 2 * 1_048_576;

export interface Sound {
  uri: string;
  /** Duração e desenho das ondas, quando dá para ler sem decodificar. */
  seconds: number | null;
  bars: number[] | null;
}

/** Baixa o áudio e o deixa num formato que o aparelho toca (veja caf.ts). */
async function loadSound(message: Message): Promise<Sound> {
  const uri = await localFile(mediaRequest(message));
  if (Platform.OS === 'web') return { uri, seconds: null, bars: null };
  const file = new File(uri);
  const bytes = await file.bytes();
  const voice = oggVoice(bytes);
  const caf = Platform.OS === 'ios' && voice ? oggOpusToCaf(bytes) : null;
  if (!caf) return { uri, seconds: voice?.seconds ?? null, bars: voice?.bars ?? null };
  // Fora da pasta do original, que é trocada inteira quando a pessoa compartilha o arquivo.
  return { uri: await derivedFile(`${message.id}.caf`, caf), seconds: voice!.seconds, bars: voice!.bars };
}

/** Fora da área das conversas: um evento em tempo real não faz baixar de novo o que não muda. */
export const soundQuery = (message: Message) => ({
  queryKey: ['whatsapp-sound', message.id],
  queryFn: () => loadSound(message),
  staleTime: Infinity,
});

export function useSound(message: Message) {
  return useQuery({
    ...soundQuery(message),
    enabled: message.media?.status === 'READY' && (message.media.size ?? 0) <= AUTO_DOWNLOAD,
  });
}

const sizes = new Map<string, { width: number; height: number }>();

/** Guarda a medida da foto: ao rolar de volta, o balão já nasce do tamanho certo. */
export const rememberSize = (id: string, width: number, height: number) => sizes.set(id, { width, height });
export const knownSize = (id: string) => sizes.get(id);

/**
 * Medida da foto no balão, como no WhatsApp: a deitada ocupa a largura toda, com a altura dela; a em pé fica mais estreita e
 * é cortada no meio quando é muito comprida.
 */
export function photoBox(size: { width: number; height: number } | undefined, room: number) {
  if (!size?.width || !size.height) return { width: room, height: Math.round(room * 0.75) };
  if (size.height > size.width) {
    const width = Math.round(room * 0.82);
    return {
      width,
      height: Math.min(Math.round(width * 1.42), Math.round((width * size.height) / size.width)),
    };
  }
  return { width: room, height: Math.max(84, Math.round((room * size.height) / size.width)) };
}
