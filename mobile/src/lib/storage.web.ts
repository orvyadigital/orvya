// Prévia no navegador, só em desenvolvimento.
const PREFIX = 'orvya:';

export const storage = {
  get<T>(key: string): T | undefined {
    const raw = window.localStorage.getItem(PREFIX + key);
    return raw === null ? undefined : (JSON.parse(raw) as T);
  },
  set: (key: string, value: unknown) => window.localStorage.setItem(PREFIX + key, JSON.stringify(value)),
  remove: (key: string) => window.localStorage.removeItem(PREFIX + key),
};

const memory = new Map<string, unknown>();
/** Na prévia, só até recarregar a página: os arquivos escolhidos também não sobrevivem. */
export const cacheStorage = {
  get: <T>(key: string) => memory.get(key) as T | undefined,
  set: (key: string, value: unknown) => void memory.set(key, value),
  remove: (key: string) => void memory.delete(key),
};
