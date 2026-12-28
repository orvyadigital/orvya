import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isMetaOrigin, loadSdk, openSignup, readSession } from './embeddedSignup';

const APP = { appId: '1', configId: '2', version: 'v27.0' };
const FINISH = JSON.stringify({
  type: 'WA_EMBEDDED_SIGNUP',
  event: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING',
  data: { phone_number_id: '11', waba_id: '22', business_id: '33' },
});
type Login = Parameters<typeof openSignup>[0]['login'];
const announce = (data: string, origin = 'https://www.facebook.com') =>
  window.dispatchEvent(new MessageEvent('message', { data, origin }));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it.each([
  ['https://www.facebook.com', true],
  ['https://facebook.com', true],
  ['http://www.facebook.com', false],
  ['https://facebook.com.exemplo.test', false],
  ['https://falsofacebook.com', false],
  ['null', false],
])('origem %s', (origin, ok) => expect(isMetaOrigin(origin)).toBe(ok));

it('lê o número escolhido, a desistência e ignora o resto', () => {
  expect(readSession(FINISH)).toEqual({ info: { phoneNumberId: '11', wabaId: '22', businessId: '33' } });
  expect(readSession({ type: 'WA_EMBEDDED_SIGNUP', event: 'CANCEL', data: {} })).toEqual({ failed: null });
  expect(readSession('não é json')).toBeNull();
  expect(readSession({ type: 'outro' })).toBeNull();
});

it('junta o código e o número, e só pede a coexistência quando escolhida', async () => {
  const login = vi.fn<Login>((done) => {
    announce(FINISH);
    done({ authResponse: { code: 'codigo' } });
  });
  await expect(openSignup({ init: vi.fn(), login }, APP, true)).resolves.toEqual({
    code: 'codigo',
    phoneNumberId: '11',
    wabaId: '22',
    businessId: '33',
  });
  expect(login.mock.calls[0][1]).toMatchObject({
    config_id: '2',
    response_type: 'code',
    extras: { features: [{ name: 'whatsapp_business_app_onboarding' }] },
  });
  await openSignup({ init: vi.fn(), login }, APP, false);
  expect(login.mock.calls[1][1].extras).toEqual({ version: 'v5' });
});

it('aviso de outra origem não vale, e sem aviso segue só com o código', async () => {
  const login = vi.fn<Login>((done) => {
    announce(FINISH, 'https://exemplo.test');
    done({ authResponse: { code: 'codigo' } });
  });
  const result = openSignup({ init: vi.fn(), login }, APP, true);
  await vi.advanceTimersByTimeAsync(3000);
  await expect(result).resolves.toEqual({ code: 'codigo' });
});

it('fechar a janela é desistência, não erro', async () => {
  const login = vi.fn<Login>((done) => done({ authResponse: null }));
  await expect(openSignup({ init: vi.fn(), login }, APP, true)).resolves.toBeNull();
});

it('desistir pelo Orvya encerra a espera quando a janela não abriu', async () => {
  const abort = new AbortController();
  const result = openSignup({ init: vi.fn(), login: vi.fn<Login>() }, APP, true, abort.signal);
  abort.abort();
  await expect(result).resolves.toBeNull();
});

it('espera o componente completo e não usa o objeto provisório do carregador', async () => {
  const script = () => document.head.querySelector<HTMLScriptElement>('script[src*="connect.facebook.net"]')!;
  const failed = loadSdk(APP);
  window.FB = { init: vi.fn(), login: vi.fn<Login>() };
  script().onload?.(new Event('load'));
  const refused = expect(failed).rejects.toThrow('SDK não respondeu');
  await vi.advanceTimersByTimeAsync(15_000);
  await refused;
  // A tentativa seguinte recomeça sem o provisório, que impediria o carregador de baixar de novo.
  expect(window.FB).toBeUndefined();

  const ready = loadSdk(APP);
  const full = { init: vi.fn(), login: vi.fn<Login>() };
  window.FB = full;
  window.fbAsyncInit?.();
  await expect(ready).resolves.toBe(full);
  expect(full.init).toHaveBeenCalledWith(expect.objectContaining({ appId: '1', version: 'v27.0' }));
});
