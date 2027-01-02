import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import fixtures from '@/test/fixtures/superadmin.json';
import { SettingsTab } from './SettingsTab';
import type { CaptainSettingsView, CaptainSubscriptionView, OfficePolicyView } from './types';

const me = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/lib/auth', () => ({ useMe: () => me.current }));
me.current = fixtures.me;
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
  me.current = fixtures.me;
});

const SETTINGS: CaptainSettingsView = {
  keySource: 'settings',
  keyLast4: 'ab12',
  ready: true,
  lastError: null,
  lastErrorAt: null,
};

const SUBSCRIPTION: CaptainSubscriptionView = {
  configured: true,
  tokenLast4: 'oat1',
  tenantId: null,
  tenantName: null,
  allOffices: true,
  offices: [{ id: 't1', name: 'Escritório Um' }],
  lastError: null,
  lastErrorAt: null,
};

const PRICES = {
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
};
const TABLE = { 'claude-opus-5-5': null, 'claude-sonnet-5-5': null, 'claude-haiku-5-5': null };

const POLICY: OfficePolicyView = {
  enabled: true,
  models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  routes: {
    standard: { model: 'claude-sonnet-5-5', effort: 'medium' },
    strong: { model: 'claude-opus-5-5', effort: 'high' },
    light: { model: 'claude-haiku-5-5', effort: 'low' },
    publications: { model: 'claude-sonnet-5-5', effort: 'medium' },
    fallback: { model: 'claude-sonnet-5-5', effort: 'high' },
  },
  tablePrices: PRICES,
  own: { publications: null, prices: TABLE },
  credit: { valueCents: 10, marginPct: 30, usdBrl: 5.5, minPerQuestion: 1 },
  defaultCredits: 500,
  defaultDocuments: 50,
  defaultAssistants: 3,
  plans: [
    {
      id: 'p1',
      code: 'essencial',
      name: 'Essencial',
      isActive: true,
      enabled: true,
      own: { credits: null, documents: null, assistants: null },
    },
  ],
};

function open(settings: Partial<CaptainSettingsView> = {}, policy: Partial<OfficePolicyView> = {}) {
  vi.spyOn(api, 'get').mockImplementation(
    async (path: string) =>
      (path.endsWith('/policy')
        ? { policy: { ...POLICY, ...policy } }
        : { settings: { ...SETTINGS, ...settings } }) as never,
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>
          <SettingsTab />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('mostra os quatro últimos caracteres da chave salva e salva uma chave nova', async () => {
  open();
  expect(await screen.findByText('Configurado')).toBeTruthy();
  expect(screen.getByText('ab12')).toBeTruthy();
  const put = vi.spyOn(api, 'put').mockResolvedValue({ settings: SETTINGS } as never);
  fireEvent.change(screen.getByLabelText('Trocar a chave'), { target: { value: '  sk-ant-api03-nova  ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith('/superadmin/captain/settings', { apiKey: 'sk-ant-api03-nova' }),
  );
});

it('o botão Testar confere a chave guardada', async () => {
  open();
  await screen.findByText('Configurado');
  const post = vi.spyOn(api, 'post').mockResolvedValue({
    ok: true,
    message: 'A chave está válida: o Orvya IA pode responder.',
    settings: SETTINGS,
  } as never);
  fireEvent.click(screen.getByRole('button', { name: 'Testar' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/superadmin/captain/settings/test', {}));
});

it('sem chave, avisa que o Orvya IA não responde e não deixa testar', async () => {
  open({ keySource: null, keyLast4: null, ready: false });
  expect(await screen.findByText('Sem chave')).toBeTruthy();
  expect(screen.getByText(/só responde depois que a chave for salva/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Testar' }).hasAttribute('disabled')).toBe(true);
});

it('mostra a recusa da chave quando a Anthropic a rejeitou', async () => {
  open({ lastError: 'A Anthropic recusou esta chave de API.', lastErrorAt: '2026-12-08T10:00:00Z' });
  expect(await screen.findByText(/A chave foi recusada/)).toBeTruthy();
});

it('deixa a assinatura do Claude valer para todos os escritórios', async () => {
  open({ subscription: SUBSCRIPTION });
  expect(await screen.findByText('Em uso')).toBeTruthy();
  expect(screen.getByText('todos os escritórios')).toBeTruthy();
  const office = screen.getByLabelText('Escritório') as HTMLSelectElement;
  expect(office.value).toBe('*');
  expect(screen.getByRole('option', { name: 'Todos os escritórios' })).toBeTruthy();

  const put = vi.spyOn(api, 'put').mockResolvedValue({
    settings: { ...SETTINGS, subscription: SUBSCRIPTION },
  } as never);
  fireEvent.change(office, { target: { value: 't1' } });
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith('/superadmin/captain/settings', { subscriptionTenantId: 't1' }),
  );
});

it('oferece todos os escritórios para a assinatura do Claude', async () => {
  open({
    subscription: { ...SUBSCRIPTION, tenantId: 't1', tenantName: 'Escritório Um', allOffices: false },
  });
  const office = (await screen.findByLabelText('Escritório')) as HTMLSelectElement;
  expect(office.value).toBe('t1');
  expect(screen.getByRole('option', { name: 'Todos os escritórios' })).toBeTruthy();

  const put = vi.spyOn(api, 'put').mockResolvedValue({
    settings: { ...SETTINGS, subscription: SUBSCRIPTION },
  } as never);
  fireEvent.change(office, { target: { value: '*' } });
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith('/superadmin/captain/settings', { subscriptionTenantId: '*' }),
  );
});

it('salva só o que mudou nas rotas, nos créditos e nos preços', async () => {
  open();
  const strong = await screen.findByLabelText('Modelo', { selector: '#captain-strong-model' });
  const put = vi.spyOn(api, 'put').mockResolvedValue({ policy: POLICY } as never);
  fireEvent.change(strong, { target: { value: 'claude-sonnet-5-5' } });
  fireEvent.change(screen.getByLabelText('Inteligência', { selector: '#captain-light-effort' }), {
    target: { value: '' },
  });
  fireEvent.change(screen.getByLabelText('Câmbio'), { target: { value: '5,25' } });
  fireEvent.change(screen.getByLabelText('Saída do Claude Opus 5.5'), { target: { value: '22' } });
  fireEvent.click(screen.getByLabelText('Ligada'));
  fireEvent.click(screen.getAllByRole('button', { name: 'Salvar opções' })[0]);
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith('/superadmin/captain/offices/policy', {
      routes: {
        strong: { model: 'claude-sonnet-5-5', effort: 'high' },
        light: { model: 'claude-haiku-5-5', effort: null },
        fallback: null,
      },
      prices: { 'claude-opus-5-5': { ...PRICES['claude-opus-5-5'], output: 22 } },
      credit: { ...POLICY.credit, usdBrl: 5.25 },
    }),
  );
});

it('a rota Publicações e o preço de um modelo voltam ao padrão, e o preço novo se confirma', async () => {
  const model = 'claude-opus-5-5';
  open(
    {},
    {
      own: {
        publications: { model, effort: 'low' },
        prices: { ...TABLE, [model]: { ...PRICES[model], input: 9 } },
      },
      estimatedPrices: ['claude-haiku-5-5'],
    },
  );
  const publications = (await screen.findByLabelText('Modelo', {
    selector: '#captain-publications-model',
  })) as HTMLSelectElement;
  const input = screen.getByLabelText('Entrada do Claude Opus 5.5') as HTMLInputElement;
  expect([publications.value, input.value]).toEqual([model, '9']);
  const put = vi.spyOn(api, 'put').mockResolvedValue({ policy: POLICY } as never);
  fireEvent.change(publications, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Usar o de tabela no Claude Opus 5.5' }));
  expect(input.value).toBe('4');
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar o preço do Claude Haiku 5.5' }));
  fireEvent.click(screen.getAllByRole('button', { name: 'Salvar opções' })[0]);
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith('/superadmin/captain/offices/policy', {
      routes: { publications: null },
      prices: { [model]: null, 'claude-haiku-5-5': PRICES['claude-haiku-5-5'] },
    }),
  );
});

it.each([
  ['5,80', 5.8],
  ['5.80', 5.8],
  ['1.234,56', 1234.56],
])('o câmbio digitado como %s é gravado como %d', async (typed, saved) => {
  open();
  const rate = await screen.findByLabelText('Câmbio');
  const put = vi.spyOn(api, 'put').mockResolvedValue({ policy: POLICY } as never);
  fireEvent.change(rate, { target: { value: typed } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Salvar opções' })[0]);
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      '/superadmin/captain/offices/policy',
      expect.objectContaining({ credit: { ...POLICY.credit, usdBrl: saved } }),
    ),
  );
});

it('a releitura das regras atualiza a tela sem desfazer o que foi digitado e não foi salvo', async () => {
  open();
  const credits = (await screen.findByLabelText('Créditos/mês')) as HTMLInputElement;
  const documents = screen.getByLabelText('Documentos') as HTMLInputElement;
  const reread = (defaultDocuments: number) =>
    act(async () => {
      vi.mocked(api.get).mockResolvedValue({ policy: { ...POLICY, defaultDocuments } } as never);
      await clients[0].invalidateQueries({ queryKey: ['sa', 'captain', 'offices', 'policy'] });
      // O React Query avisa a tela no ciclo seguinte.
      await new Promise((done) => setTimeout(done));
    });
  await reread(80);
  expect(documents.value).toBe('80');
  fireEvent.change(credits, { target: { value: '700' } });
  await reread(90);
  expect(credits.value).toBe('700');
});

it('mostra quantos créditos gasta uma pergunta típica em cada rota', async () => {
  open();
  // Padrão (Sonnet 5.5): 20 mil lidos do cache, 3 mil de entrada e 1.500 de saída = US$ 0,023 → 1,64 crédito.
  // Padrão, Publicações e Reserva no Sonnet; o Forte, no Opus 5.5, fica em 3,2.
  // Etiquetas na ordem das rotas: Padrão, Forte e Publicações (a Reserva mostra a chave de ligar no lugar).
  // A etiqueta fica ao lado do nome da rota, no topo do cartão dela.
  await screen.findByText('Forte', { selector: 'p' });
  const chip = (route: string) =>
    screen.getByText(route, { selector: 'p' }).parentElement?.querySelector('span')?.textContent;
  expect(['Padrão', 'Forte', 'Publicações'].map(chip)).toEqual([
    '~1,6 créditos',
    '~3,2 créditos',
    '~1,6 créditos',
  ]);
});
