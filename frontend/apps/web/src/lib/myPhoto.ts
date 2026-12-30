import { useSyncExternalStore } from 'react';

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

/** Endereço da foto de quem está usando o app; sem foto, o avatar mostra as iniciais. */
export function useMyPhoto(hasPhoto: boolean) {
  const current = useSyncExternalStore(subscribe, () => version);
  return hasPhoto ? `/api/v1/me/photo?v=${current}` : undefined;
}
