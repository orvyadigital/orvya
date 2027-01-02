import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { ConversationDetail } from './api';
import { GroupPanel } from './GroupPanel';
import type { Group, Participant } from './groups';

vi.mock('@/lib/auth', () => ({
  ME_KEY: ['auth', 'me'],
  useMe: () => ({ user: { id: 'owner' }, features: { whatsapp: true } }),
  usePerms: () => ({ can: () => true, canCreateActivity: () => true, readOnly: false }),
}));
vi.mock('@/app/quickAdd', () => ({ useQuickAdd: () => vi.fn() }));

const person = (id: string, name: string, extra: Partial<Participant> = {}): Participant => ({
  id,
  name,
  phone: null,
  saved: true,
  me: false,
  contactId: null,
  role: 'MEMBER',
  number: `55119${id}`,
  ...extra,
});
const group = (extra: Partial<Group> = {}): Group => ({
  id: 'g1',
  subject: 'Família Silva',
  description: 'Inventário',
  photoAt: null,
  createdAt: '2026-12-01T12:00:00Z',
  createdBy: 'Ana',
  size: 3,
  left: false,
  admin: true,
  can: { edit: true, send: true, add: true, manage: true },
  settings: {
    infoAdminsOnly: false,
    messagesAdminsOnly: false,
    membersCanAdd: false,
    membersCanShareHistory: false,
    approvalRequired: false,
  },
  participants: [
    person('1', 'Você', { me: true, role: 'ADMIN' }),
    person('2', 'Ana', { role: 'OWNER' }),
    person('3', '~Bruno', { saved: false, phone: '(11) 91234-5678' }),
  ],
  ...extra,
});
const conversation = {
  id: 'g1',
  connectionId: 'n1',
  phone: null,
  profileName: 'Família Silva',
  name: 'Família Silva',
  contact: null,
  assignedTo: null,
  status: 'OPEN',
  isGroup: true,
  muted: false,
  matter: null,
  secrecy: false,
  suggestions: [],
  lists: [],
} as unknown as ConversationDetail;
const clients: QueryClient[] = [];

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

async function open(g: Group) {
  vi.spyOn(api, 'get').mockImplementation((async (path: string) =>
    path.endsWith('/group') ? g : path.endsWith('/requests') ? { items: [] } : []) as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter>
          <GroupPanel conversation={conversation} onOpen={vi.fn()} />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  await screen.findByText('Grupo · 3 membros');
}

it('mostra os dados e os membros, com os administradores marcados', async () => {
  await open(group());
  const members = within(screen.getByRole('region', { name: '3 membros' }));
  expect(members.getAllByText('Administrador')).toHaveLength(2);
  expect(members.getByText('(11) 91234-5678')).toBeTruthy();
  // A própria pessoa não tem menu.
  expect(members.queryByRole('button', { name: 'Opções de Você' })).toBeNull();
});

it('muda uma permissão do grupo', async () => {
  const patch = vi.spyOn(api, 'patch').mockResolvedValue(group() as never);
  await open(group());
  fireEvent.click(screen.getByRole('switch', { name: 'Enviar mensagens' }));
  await waitFor(() =>
    expect(patch).toHaveBeenCalledWith('/whatsapp/conversations/g1/group', { messagesAdminsOnly: true }),
  );
});

it('os pedidos para entrar só são buscados com a aprovação de novos membros ligada', async () => {
  const asked = () => vi.mocked(api.get).mock.calls.filter(([path]) => path.endsWith('/group/requests'));
  await open(group());
  expect(asked()).toHaveLength(0);
  cleanup();
  await open(group({ settings: { ...group().settings, approvalRequired: true } }));
  await waitFor(() => expect(asked()).toHaveLength(1));
});

it('a descrição começada pergunta antes de fechar', async () => {
  await open(group());
  fireEvent.click(screen.getByRole('button', { name: 'Mudar a descrição do grupo' }));
  const dialog = await screen.findByRole('dialog', { name: 'Descrição do grupo' });
  const field = () => screen.getByRole('textbox', { name: 'Descrição do grupo' }) as HTMLTextAreaElement;
  fireEvent.change(field(), { target: { value: 'Inventário e partilha' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: 'Descartar alterações?' })).getByRole('button', {
      name: 'Continuar editando',
    }),
  );
  await screen.findByRole('dialog', { name: 'Descrição do grupo' });
  expect(field().value).toBe('Inventário e partilha');
});

it('quem não é administrador não vê permissões, convite nem adicionar', async () => {
  await open(group({ admin: false, can: { edit: false, send: true, add: false, manage: false } }));
  expect(screen.queryByText('Os membros podem')).toBeNull();
  expect(screen.queryByText('Convite')).toBeNull();
  expect(screen.queryByText('Adicionar membro')).toBeNull();
  expect(screen.getByRole('button', { name: 'Sair do grupo' })).toBeTruthy();
});
