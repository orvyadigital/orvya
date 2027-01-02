import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ODS_KEY, type OdsConnection } from './client';
import { OdsAccountCard, OdsKeyCard } from './Connection';
import { OdsGate } from './OdsignArea';

const perms = vi.hoisted(() => ({ canPlatform: true, canWrite: true }));
vi.mock('../ui', async (original) => ({
  ...(await original<typeof import('../ui')>()),
  useSaPerms: () => perms,
}));
const http = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), del: vi.fn() }));
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, ...http } };
});

const ON: OdsConnection = {
  state: 'on',
  url: 'https://odsign.test',
  keyId: 'ods_abc',
  person: { name: 'Ana Souza', email: 'ana@odsign.test' },
  modules: ['accounts'],
  message: null,
};
const OFF: OdsConnection = { ...ON, state: 'off', keyId: null, person: null, modules: [] };
const SIGN_IN: OdsConnection = { ...ON, state: 'sign-in', person: null, modules: [] };
const LISTS = [...ODS_KEY, 'general', 'accounts'];

function open(view: OdsConnection) {
  http.get.mockResolvedValue(view);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(LISTS, 'lido antes');
  client.setQueryData(['sa', 'tenants'], 'do Orvya');
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>
          <OdsAccountCard />
          <OdsKeyCard />
          <OdsGate title="Contas e usuários">Conteúdo do ODSign</OdsGate>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return client;
}
const card = async (name: string) => within(await screen.findByRole('region', { name }));
const confirm = async (title: string, name: string) =>
  fireEvent.click(within(await screen.findByRole('dialog', { name: title })).getByRole('button', { name }));

beforeEach(() => {
  Object.values(http).forEach((f) => f.mockReset());
  Object.assign(perms, { canPlatform: true, canWrite: true });
});
afterEach(cleanup);

describe('ligação com o ODSign', () => {
  it('ligado, mostra a conta da pessoa, a chave e o conteúdo', async () => {
    open(ON);
    const account = await card('Conta do ODSign');
    expect(account.getByText('Ana Souza')).toBeTruthy();
    expect(account.getByRole('link').getAttribute('href')).toBe('https://odsign.test/configuracoes/perfil');
    const key = await card('Ligação com o ODSign');
    expect(key.getByText('Ligado')).toBeTruthy();
    expect(key.getByText('ods_abc')).toBeTruthy();
    expect(screen.getByText('Conteúdo do ODSign')).toBeTruthy();
  });

  it('desligar a conta pede confirmação e tira da tela tudo o que veio de lá', async () => {
    http.del.mockResolvedValue(SIGN_IN);
    const client = open(ON);
    fireEvent.click((await card('Conta do ODSign')).getByRole('button', { name: 'Desligar' }));
    expect(http.del).not.toHaveBeenCalled();
    await confirm('Desligar a sua conta do ODSign?', 'Desligar a conta');
    await waitFor(() => expect(screen.queryByText('Conteúdo do ODSign')).toBeNull());
    expect(http.del).toHaveBeenCalledWith('/superadmin/odsign/sign-in');
    expect(client.getQueryData(LISTS)).toBeUndefined();
    expect(client.getQueryData(['sa', 'tenants'])).toBe('do Orvya');
    // No lugar da página, o pedido para entrar, com o nome dela no topo.
    expect(screen.getByRole('heading', { name: 'Contas e usuários' })).toBeTruthy();
    expect(screen.getAllByLabelText(/E-mail no ODSign/).length).toBeGreaterThan(0);
  });

  it('desligar o ODSign vale para a equipe toda e some com os dois cartões', async () => {
    http.del.mockResolvedValue(OFF);
    open(ON);
    fireEvent.click((await card('Ligação com o ODSign')).getByRole('button', { name: 'Desligar' }));
    await confirm('Desligar o ODSign deste painel?', 'Desligar o ODSign');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Conta do ODSign' })).toBeNull());
    expect(http.del).toHaveBeenCalledWith('/superadmin/odsign/key');
    expect(screen.queryByRole('region', { name: 'Ligação com o ODSign' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Ligar o ODSign' })).toBeTruthy();
  });

  it('quem só consulta vê a chave sem os botões; quem não cuida da Plataforma nem a vê', async () => {
    perms.canWrite = false;
    open(ON);
    expect((await card('Ligação com o ODSign')).queryByRole('button')).toBeNull();
    cleanup();
    perms.canPlatform = false;
    open(OFF);
    expect(await screen.findByText(/Peça a quem cuida da Plataforma/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Ligação com o ODSign' })).toBeNull();
  });

  it('com a chave recusada, diz o motivo no cartão e no lugar da página', async () => {
    open({ ...ON, state: 'error', message: 'O ODSign recusou a chave.' });
    const key = await card('Ligação com o ODSign');
    expect(key.getByText('Com erro')).toBeTruthy();
    expect(key.getByText('O ODSign recusou a chave.')).toBeTruthy();
    expect(screen.queryByText('Conteúdo do ODSign')).toBeNull();
  });

  it('sem resposta, confere a ligação de novo sozinha e volta com o ODSign', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      open({ ...ON, state: 'error', message: 'O ODSign não respondeu.' });
      expect(await screen.findByText('Com erro')).toBeTruthy();
      http.get.mockResolvedValue(ON);
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(await screen.findByText('Conteúdo do ODSign')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
