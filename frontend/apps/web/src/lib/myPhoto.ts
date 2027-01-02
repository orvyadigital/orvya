import { useSyncExternalStore } from 'react';
import type { Me } from './auth';

// Muda a cada foto enviada: o endereço da foto é sempre o mesmo, e o navegador mostraria a anterior.
let version = Date.now();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Avisa os avatares da própria pessoa (cabeçalho e Meu perfil) que a foto mudou. */
export function myPhotoChanged() {
  version = Date.now();
  listeners.forEach((listener) => listener());
}

/**
 * Endereço da foto de quem está usando o app; sem foto, o avatar mostra as iniciais. Leva a pessoa porque o navegador guarda
 * a imagem por um tempo: sem ela, quem entra em seguida no mesmo computador veria a foto de quem saiu.
 */
export function useMyPhoto({ id, hasPhoto }: Pick<Me['user'], 'id' | 'hasPhoto'>) {
  const current = useSyncExternalStore(subscribe, () => version);
  return hasPhoto ? `/api/v1/me/photo?u=${id}&v=${current}` : undefined;
}
