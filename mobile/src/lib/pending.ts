import { cacheStorage } from './storage';

/**
 * O que a pessoa mandou e ainda não saiu do aparelho, por sessão (pessoa e escritório). Fica no cache do app, fora de
 * qualquer backup, para sobreviver ao fechamento; sai ao ser enviado ou descartado e na saída da conta.
 */
interface Item {
  clientId?: string;
  file?: { uri: string };
}
type Lists = Record<string, Item[]>;

const KEY = 'envios';
const lists = () => cacheStorage.get<Lists>(KEY) ?? {};

/** Nome com que o arquivo está na pasta, sem o caminho, que muda quando o app é atualizado. */
export const storedName = (uri: string) => decodeURIComponent(uri.split('/').pop() ?? '');

export const pending = {
  get: <T extends object>(key: string) => lists()[key] as T[] | undefined,
  set(key: string, list: Item[]) {
    const { [key]: _before, ...others } = lists();
    cacheStorage.set(KEY, list.length ? { ...others, [key]: list } : others);
  },
  /** Passa por todos os itens guardados, de qualquer sessão. */
  revive<T extends object>(update: (item: T) => T) {
    const entries = Object.entries(lists());
    if (!entries.length) return;
    cacheStorage.set(KEY, Object.fromEntries(entries.map(([key, list]) => [key, (list as T[]).map(update)])));
  },
  /** Arquivos à espera do envio: a limpeza dos arquivos abertos não os apaga. */
  files: () =>
    new Set(
      Object.values(lists())
        .flat()
        .flatMap(({ file }) => (file ? [storedName(file.uri)] : [])),
    ),
  clear: () => cacheStorage.remove(KEY),
};
