import { File, Paths, type Directory } from 'expo-file-system';

type Values = Record<string, unknown>;

/** Valores num arquivo JSON do próprio app, lido uma vez e regravado a cada mudança. */
function storeIn(folder: () => Directory, name: string) {
  let cache: Values | null = null;
  const file = () => new File(folder(), name);

  function load(): Values {
    if (cache) return cache;
    try {
      const source = file();
      const parsed: unknown = source.exists ? JSON.parse(source.textSync()) : {};
      cache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Values) : {};
    } catch {
      cache = {};
    }
    return cache;
  }

  function save() {
    try {
      const target = file();
      if (!target.exists) target.create();
      target.writeSync(JSON.stringify(cache ?? {}));
    } catch {
      // Guardar é conveniência: sem espaço ou sem acesso, o app segue com o valor em memória.
    }
  }

  return {
    get: <T>(key: string): T | undefined => load()[key] as T | undefined,
    set(key: string, value: unknown) {
      load()[key] = value;
      save();
    },
    remove(key: string) {
      delete load()[key];
      save();
    },
  };
}

/**
 * Preferências do aparelho (último acesso, visão da agenda, avisos dispensados). Nada sigiloso entra aqui: a sessão fica no
 * Keychain (secure-store.ts).
 */
export const storage = storeIn(() => Paths.document, 'preferencias.json');

/** O que tem dados do escritório e só vale por um tempo: fica no cache, fora do backup do iPhone. */
export const cacheStorage = storeIn(() => Paths.cache, 'pendentes.json');
