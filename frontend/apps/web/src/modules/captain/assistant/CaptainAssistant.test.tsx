import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Link, MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import { CaptainAssistantProvider, CaptainSideDock, useCaptainAssistant } from './CaptainAssistant';

const id = (ms: number) => `c${ms.toString(36).padStart(8, '0')}${'a'.repeat(16)}`;
const OLD = id(Date.UTC(2026, 11, 17));
const NEW = id(Date.UTC(2026, 11, 24));
const account = vi.hoisted(() => ({ id: '', tenant: 'escritorio-a', config: {} as Record<string, boolean> }));
vi.mock('@/lib/auth', () => ({
  ME_KEY: ['auth', 'me'],
  useMe: () => ({
    user: { id: account.id },
    tenant: { id: account.tenant },
    preferences: { widgetsConfig: account.config },
  }),
}));
vi.mock('../api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api')>()),
  useCaptainFeature: () => ({ visible: true, usable: true }),
}));
vi.mock('../chat/CaptainChat', () => ({
  default: ({
    chatId,
    onChatId,
    onClose,
    onMode,
  }: {
    chatId: string | null;
    onChatId: (id: string) => void;
    onClose: () => void;
    onMode: (mode: string) => void;
  }) => (
    <>
      <p>Conversa {chatId ?? 'nova'}</p>
      <button onClick={() => onChatId('guardada')}>Conversar</button>
      <button onClick={onClose}>Fechar</button>
      <button onClick={() => onMode('floating')}>Flutuante</button>
    </>
  ),
}));
beforeEach(() => {
  account.config = {};
  account.tenant = 'escritorio-a';
  vi.spyOn(api, 'put').mockImplementation((async (_path: string, body: { widgetsConfig: object }) => {
    account.config = { ...account.config, ...body.widgetsConfig };
    return {};
  }) as typeof api.put);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  sessionStorage.clear();
});

function State() {
  const { open, mode, openCaptain } = useCaptainAssistant();
  return (
    <>
      <output>{open ? mode : 'fechado'}</output>
      <button onClick={() => openCaptain()}>Abrir</button>
      <Link to="/app/workspace">Início</Link>
      <Link to="/app/matters">Processos</Link>
    </>
  );
}
/** Abre o app de novo na mesma aba, com o que ela guardou. */
const reopen = (user: string, path = '/app/workspace') => {
  cleanup();
  account.id = user;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <FeedbackProvider>
          <CaptainAssistantProvider>
            <State />
            <CaptainSideDock />
          </CaptainAssistantProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};
/** Abre o app como em outro computador: nada guardado no navegador. */
const visit = (user: string, path?: string) => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
  reopen(user, path);
};
const state = () => screen.getByRole('status').textContent;
const click = (name: string) => fireEvent.click(screen.getByText(name));

it('conta nova: vem encaixado no Início e só lá', () => {
  visit(NEW);
  expect(state()).toBe('side');
  click('Processos');
  expect(state()).toBe('fechado');
  click('Início');
  expect(state()).toBe('side');
  visit(NEW, '/app/matters');
  expect(state()).toBe('fechado');
  expect(api.put).not.toHaveBeenCalled();
});

it('conta nova: fechar no Início vale em outro computador, e reabrir também', async () => {
  visit(NEW);
  fireEvent.click(await screen.findByText('Fechar'));
  expect(state()).toBe('fechado');
  await waitFor(() => expect(account.config.home_pref_captain_home_closed).toBe(true));
  visit(NEW);
  expect(state()).toBe('fechado');
  click('Abrir');
  await waitFor(() => expect(account.config.home_pref_captain_home_open).toBe(true));
  visit(NEW);
  expect(state()).toBe('side');
});

it('conta nova: o layout escolhido vale em outro computador', async () => {
  visit(NEW);
  fireEvent.click(await screen.findByText('Flutuante'));
  await waitFor(() => expect(account.config.home_pref_captain_mode_floating).toBe(true));
  visit(NEW);
  expect(state()).toBe('floating');
});

it('conta nova: aberto a pedido, segue nas outras páginas', () => {
  visit(NEW, '/app/matters');
  click('Abrir');
  click('Início');
  click('Processos');
  expect(state()).toBe('side');
});

it('a conversa guardada na aba volta só para a mesma pessoa, no mesmo escritório', async () => {
  visit(OLD);
  click('Abrir');
  fireEvent.click(await screen.findByText('Conversar'));
  expect(screen.getByText('Conversa guardada')).toBeTruthy();
  account.tenant = 'escritorio-b';
  reopen(OLD);
  expect(await screen.findByText('Conversa nova')).toBeTruthy();
  account.tenant = 'escritorio-a';
  reopen(NEW);
  expect(await screen.findByText('Conversa nova')).toBeTruthy();
  reopen(OLD);
  expect(await screen.findByText('Conversa guardada')).toBeTruthy();
});

it('conta existente: nada muda e nada vai para a conta', async () => {
  visit(OLD);
  expect(state()).toBe('fechado');
  click('Abrir');
  expect(state()).toBe('side');
  click('Processos');
  expect(state()).toBe('side');
  fireEvent.click(await screen.findByText('Flutuante'));
  click('Início');
  fireEvent.click(await screen.findByText('Fechar'));
  expect(state()).toBe('fechado');
  expect(localStorage.getItem('orvya.captain.mode')).toBe('floating');
  expect(api.put).not.toHaveBeenCalled();
});
