import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { keys, type Connection } from './api';
import { WhatsAppSettings } from './WhatsAppSettings';

// A janela da Meta não abre no teste.
vi.mock('./embeddedSignup', () => ({ loadSdk: async () => ({}), openSignup: vi.fn() }));

// As configurações só abrem com a pessoa conectada, com acesso às da administração.
vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  usePerms: () => ({ can: () => true, readOnly: false }),
}));

const number = (id: string, name: string, status: Connection['status']) =>
  ({
    id,
    name,
    status,
    mode: 'COEXISTENCE',
    displayPhone: '(11) 3333-4444',
    verifiedName: null,
    suspended: false,
    accessMode: 'ALL',
    userIds: [],
    teamIds: [],
    aiMode: 'OFF',
  }) as unknown as Connection;
let client: QueryClient;

afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});

function open(items: Connection[]) {
  vi.spyOn(api, 'get').mockResolvedValue({ limit: 2, used: 1, signup: null, items } as never);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter>
          <WhatsAppSettings />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

it('só o número desconectado pode ter a caixa de entrada excluída, depois de digitar a confirmação', async () => {
  const del = vi.spyOn(api, 'del').mockResolvedValue({} as never);
  open([number('n1', 'Recepção', 'ACTIVE'), number('n2', 'Antigo', 'DISCONNECTED')]);
  const button = await screen.findByRole('button', { name: 'Excluir caixa de entrada de Antigo' });
  expect(screen.queryByRole('button', { name: 'Excluir caixa de entrada de Recepção' })).toBeNull();

  fireEvent.click(button);
  const dialog = await screen.findByRole('dialog', { name: 'Excluir a caixa de entrada de Antigo?' });
  const confirm = within(dialog).getByRole('button', { name: 'Excluir caixa de entrada' });
  expect((confirm as HTMLButtonElement).disabled || confirm.getAttribute('aria-disabled') === 'true').toBe(
    true,
  );
  fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'EXCLUIR' } });
  fireEvent.click(confirm);
  await waitFor(() => expect(del).toHaveBeenCalledWith('/whatsapp/connections/n2/inbox'));
});

it('número por QR Code restrito avisa para não reconectar e não oferece modelos', async () => {
  open([
    {
      ...number('n3', 'Celular', 'ACTIVE'),
      mode: 'QR',
      restriction: 'NEW_CHATS',
      restrictedUntil: '2026-12-29T15:00:00.000Z',
      groupsEnabled: false,
    },
  ]);
  await screen.findByText('O WhatsApp restringiu este número.');
  expect(screen.getByText(/Não\s+desconecte nem conecte de novo/)).toBeTruthy();
  expect(screen.queryByText('Limite de envio')).toBeNull();
  expect(screen.getByRole('button', { name: 'Cuidados com Celular' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Modelos de Celular' })).toBeNull();
});

it('o card conectado mostra só o nome e o telefone, e as ações são só ícones com nome', async () => {
  open([{ ...number('n1', 'Recepção', 'ACTIVE'), mode: 'QR', groupsEnabled: true, lastEventAt: null }]);
  expect(await screen.findByText('(11) 3333-4444')).toBeTruthy();
  expect(screen.queryByText(/Todo o escritório|Nenhum sinal ainda/)).toBeNull();
  for (const name of ['Configurar Recepção', 'Desconectar Recepção'])
    expect(screen.getByRole('button', { name }).textContent).toBe('');
  fireEvent.click(screen.getByRole('button', { name: 'Configurar Recepção' }));
  expect(await screen.findByRole('dialog')).toBeTruthy();
});

it('uma atualização que falha não fecha a janela aberta do número', async () => {
  open([number('n1', 'Recepção', 'ACTIVE')]);
  fireEvent.click(await screen.findByRole('button', { name: 'Configurar Recepção' }));
  const dialog = await screen.findByRole('dialog');
  vi.spyOn(api, 'get').mockRejectedValue(new TypeError('Failed to fetch'));
  await act(() => client.refetchQueries());
  expect(client.getQueryState(keys.connections)?.status).toBe('error');
  expect(screen.getByRole('dialog')).toBe(dialog);
});

it('os modelos e o desconectar ficam no card, e desconectar pede confirmação', async () => {
  const del = vi.spyOn(api, 'del').mockResolvedValue({} as never);
  open([number('n1', 'Recepção', 'ACTIVE')]);
  expect(await screen.findByRole('button', { name: 'Modelos de Recepção' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Desconectar Recepção' }));
  const dialog = await screen.findByRole('dialog', { name: 'Desconectar Recepção?' });
  expect(del).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Desconectar' }));
  await waitFor(() => expect(del).toHaveBeenCalledWith('/whatsapp/connections/n1'));
});

it('a cor do card diz a situação do número, sem selo', async () => {
  open([
    number('n1', 'Recepção', 'ACTIVE'),
    { ...number('n2', 'Filial', 'ACTIVE'), suspended: true },
    number('n3', 'Antigo', 'DISCONNECTED'),
  ]);
  const card = (name: string) => screen.getByRole('heading', { name }).closest('[data-slot="card"]')!;
  await screen.findByRole('heading', { name: 'Recepção' });
  expect(card('Recepção').className).toContain('bg-success-soft!');
  expect(card('Filial').className).toContain('bg-warning-soft!');
  expect(card('Antigo').className).toContain('bg-destructive-soft!');
  expect(screen.getByText(/^Desconectado · /)).toBeTruthy();
  expect(document.querySelector('[data-slot="badge"]')).toBeNull();
});

it('número banido mostra o prazo, sem o botão de conectar de novo', async () => {
  open([
    {
      ...number('n4', 'Celular', 'RECONNECT_REQUIRED'),
      mode: 'QR',
      statusReason: 'O WhatsApp baniu este número por um tempo.',
      restriction: 'TEMPORARY_BAN',
      restrictedUntil: '2026-12-29T15:00:00.000Z',
    },
  ]);
  await screen.findByText(/baniu este número por um tempo\..*Prazo:/);
  expect(screen.queryByRole('button', { name: 'Conectar de novo' })).toBeNull();
});
