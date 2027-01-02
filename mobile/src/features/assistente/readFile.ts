import { Image } from 'expo-image';
import { File } from 'expo-file-system';
import type { PickedFile } from '@/lib/file-rules';

/** O arquivo escolhido continua no aparelho? */
export const isOnDevice = (uri: string): boolean => new File(uri).exists;

/** Lado maior da foto, em pontos: da melhor leitura à que cabe com folga. */
const SIDES = [1600, 1280, 1024, 800];
let shrunk = 0;

/**
 * Reduz a foto até caber em `room` bytes. A câmera do iPhone entrega vários megas, e a mensagem não os comporta. Se não
 * der para reduzir, devolve a foto como veio, e a conferência de tamanho decide.
 */
export async function shrinkPhoto(photo: PickedFile, room: number): Promise<PickedFile> {
  if (photo.size <= room) return photo;
  let best = photo;
  try {
    for (const side of SIDES) {
      const key = `assistente-foto-${++shrunk}`;
      const image = await Image.loadAsync(photo.uri, { maxWidth: side, maxHeight: side });
      await Image.writeToCacheAsync(image, key);
      const path = await Image.getCachePathAsync(key);
      if (!path) return best;
      const reduced = new File(path.startsWith('file:') ? path : `file://${path}`);
      const target = new File(photo.uri.replace(/(\.\w+)?$/, `-${side}$1`));
      // Sai do cache das imagens: fica junto da foto escolhida, na pasta que é apagada na saída da conta.
      await reduced.move(target);
      best = { ...photo, uri: target.uri, size: target.size };
      if (best.size <= room) return best;
    }
  } catch {
    return best;
  }
  return best;
}
