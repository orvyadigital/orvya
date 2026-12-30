import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import source from '../../../public/push-sw.js?raw';

/** O arquivo de notificações fora do navegador: as peças que ele usa são dublês, e o desenho fica em `drawn`. */
const drawn: string[] = [];
const draw = new Proxy({} as Record<string, unknown>, {
  get: (target, name: string) =>
    name in target
      ? target[name]
      : (...args: unknown[]) => void drawn.push(`${name}:${name === 'fillText' ? args[0] : ''}`),
});
const show = vi.fn(async (_title: string, _options: NotificationOptions) => {});
const request = vi.fn();

async function push(data: Record<string, unknown>, pages: string[]) {
  const on: Record<string, (event: unknown) => void> = {};
  const worker = {
    addEventListener: (name: string, run: (event: unknown) => void) => (on[name] = run),
    clients: { matchAll: async () => pages.map((path) => ({ url: `https://orvya.test${path}` })) },
    registration: { showNotification: show },
  };
  new Function('self', source)(worker);
  let done: Promise<unknown> = Promise.resolve();
  on.push!({ data: { json: () => data }, waitUntil: (work: Promise<unknown>) => (done = work) });
  await done;
  return show.mock.calls[0]![1];
}
const MESSAGE = {
  title: 'Maria da Silva',
  body: 'Bom dia',
  link: '/app/crm/conversas/c1',
  tag: 'whatsapp-c1',
};

beforeEach(() => {
  drawn.length = 0;
  vi.stubGlobal('fetch', request);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 96, height: 96, close() {} }));
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => draw;
      convertToBlob = async () => ({ arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer });
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('com o Orvya aberto, a notificação traz a foto do contato em um círculo', async () => {
  request.mockResolvedValue({ ok: true, blob: async () => ({}) });
  const options = await push(MESSAGE, ['/app/workspace']);
  expect(request.mock.calls[0]![0]).toBe('/api/v1/whatsapp/conversations/c1/photo');
  expect(options.icon).toMatch(/^data:image\/png;base64,/);
  expect(drawn).toEqual(expect.arrayContaining(['arc:', 'clip:', 'drawImage:']));
});

it('sem foto, ou com o Orvya fechado, vão as iniciais, e a sessão não é renovada', async () => {
  request.mockResolvedValue({ ok: false });
  await push(MESSAGE, ['/app/workspace']);
  expect(drawn).toContain('fillText:MS');

  drawn.length = 0;
  request.mockClear();
  await push(MESSAGE, []);
  expect(request).not.toHaveBeenCalled();
  expect(drawn).toContain('fillText:MS');
});

it('a notificação de teste usa o símbolo do Orvya', async () => {
  const options = await push({ title: 'Orvya', link: '/app/crm/conversas', test: true }, ['/app/workspace']);
  expect(options.icon).toBe('/apple-touch-icon.png');
});
