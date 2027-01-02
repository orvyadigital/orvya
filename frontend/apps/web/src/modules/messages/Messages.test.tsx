import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { MessagesTab } from './MessagesTab';
import QuickRepliesTab from './QuickRepliesTab';

const access = vi.hoisted(() => ({ whatsapp: false }));
vi.mock('@/lib/auth', () => ({
  usePerms: () => ({ can: () => false, readOnly: false }),
  useMe: () => ({ user: { id: 'u1' }, tenant: { id: 't1' }, features: { whatsapp: access.whatsapp } }),
}));

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  access.whatsapp = false;
  vi.restoreAllMocks();
});

function mount(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>{node}</FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockGet(extra: Record<string, unknown>) {
  return vi.spyOn(api, 'get').mockImplementation(((path: string) => {
    if (path in extra) return Promise.resolve(extra[path]);
    return Promise.resolve([]);
  }) as never);
}

it('histórico do contato lista as mensagens com canal, processo e situação', async () => {
  mockGet({
    '/messages': [
      {
        id: 'msg1',
        channel: 'EMAIL',
        toAddress: 'ana@ana.test',
        subject: 'Andamento',
        body: 'Seu processo andou.',
        createdAt: '2026-12-16T12:00:00.000Z',
        status: 'SENT',
        sentAt: null,
        sentBy: { id: 'u1', name: 'Bruno' },
        contact: { id: 'c1', name: 'Ana' },
        matter: { id: 'm1', title: 'Ana x Banco' },
      },
    ],
  });
  mount(<MessagesTab contactId="c1" />);
  expect(await screen.findByText('Andamento')).toBeTruthy();
  expect(screen.getByText('Enviado')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Ana x Banco' }).getAttribute('href')).toBe('/app/matters/m1');
  expect(screen.queryByRole('button', { name: 'Enviar mensagem' })).toBeNull();
});

it('e-mail devolvido aparece como "Voltou" e situação desconhecida não quebra a aba', async () => {
  const base = {
    channel: 'EMAIL',
    toAddress: 'ana@ana.test',
    body: 'Texto',
    createdAt: '2026-12-16T12:00:00.000Z',
    sentAt: null,
    sentBy: { id: 'u1', name: 'Bruno' },
    contact: { id: 'c1', name: 'Ana' },
    matter: null,
  };
  mockGet({
    '/messages': [
      { ...base, id: 'm1', subject: 'Devolvido', status: 'BOUNCED' },
      { ...base, id: 'm2', subject: 'Estranho', status: 'ALGO_NOVO' },
    ],
  });
  mount(<MessagesTab contactId="c1" />);
  expect(await screen.findByText('Voltou')).toBeTruthy();
  expect(screen.getByText('Sem situação')).toBeTruthy();
});

it('histórico pagina', async () => {
  mockGet({
    '/messages': {
      items: [
        {
          id: 'msg1',
          channel: 'EMAIL',
          toAddress: 'ana@ana.test',
          subject: 'Andamento',
          body: 'Seu processo andou.',
          createdAt: '2026-12-16T12:00:00.000Z',
          status: 'SENT',
          sentAt: null,
          sentBy: { id: 'u1', name: 'Bruno' },
          contact: { id: 'c1', name: 'Ana' },
          matter: null,
        },
      ],
      nextCursor: 'x',
      total: 210,
    },
  });
  mount(<MessagesTab contactId="c1" />);
  expect(await screen.findByText('Andamento')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Próxima página' })).toBeTruthy();
  expect(document.body.textContent).toContain('210');
});

it('sem histórico, mostra só as conversas do WhatsApp; sem elas, a aba diz que está vazia', async () => {
  access.whatsapp = true;
  const chat = { id: 'w1', name: 'Ana', lastDirection: 'IN', lastPreview: 'Bom dia', unread: 0 };
  mockGet({ '/whatsapp/conversations': { items: [chat] } });
  mount(<MessagesTab contactId="c1" />);
  expect((await screen.findByRole('link', { name: /Ana/ })).getAttribute('href')).toBe(
    '/app/crm/conversas/w1',
  );
  expect(screen.queryByText('Nenhuma mensagem com o cliente')).toBeNull();
  cleanup();
  mockGet({ '/whatsapp/conversations': { items: [] } });
  mount(<MessagesTab contactId="c1" />);
  expect(await screen.findByText('Nenhuma mensagem com o cliente')).toBeTruthy();
});

it('Configurações lista as respostas rápidas, sem os modelos do antigo "Enviar mensagem"', async () => {
  mockGet({
    '/message-templates': [
      { id: 't1', kind: 'TEMPLATE', name: 'Boas-vindas', subject: 'Olá', body: 'Bem-vinda.' },
      { id: 'q1', kind: 'QUICK', name: 'Prazo', shortcut: 'prazo', subject: null, body: 'O prazo corre.' },
    ],
  });
  mount(<QuickRepliesTab />);
  expect(await screen.findByText('Prazo')).toBeTruthy();
  expect(screen.queryByText('Boas-vindas')).toBeNull();
});

it('uma atualização que falha deixa as respostas rápidas na tela', async () => {
  mockGet({
    '/message-templates': [{ id: 'q1', kind: 'QUICK', name: 'Prazo', subject: null, body: 'O prazo corre.' }],
  });
  mount(<QuickRepliesTab />);
  await screen.findByText('Prazo');
  vi.spyOn(api, 'get').mockRejectedValue(new TypeError('Failed to fetch'));
  await act(() => clients[0]!.refetchQueries());
  expect(screen.getByText('Prazo')).toBeTruthy();
});

it('a resposta rápida começada pergunta antes de fechar; em branco ou salva, fecha direto', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ id: 'q2' } as never);
  mockGet({});
  mount(<QuickRepliesTab />);
  const open = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Nova resposta rápida' }));
    return screen.findByRole('dialog', { name: 'Nova resposta rápida' });
  };
  fireEvent.click(within(await open()).getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  await open();
  const body = () => screen.getByRole('textbox', { name: /^Texto/ }) as HTMLTextAreaElement;
  expect(body().maxLength).toBe(4000);
  fireEvent.change(body(), { target: { value: 'O prazo corre.' } });
  fireEvent.keyDown(document, { key: 'Escape' });
  fireEvent.click(
    within(await screen.findByRole('dialog', { name: 'Descartar alterações?' })).getByRole('button', {
      name: 'Continuar editando',
    }),
  );
  await screen.findByRole('dialog', { name: 'Nova resposta rápida' });
  expect(body().value).toBe('O prazo corre.');

  fireEvent.change(screen.getByRole('textbox', { name: /^Nome/ }), { target: { value: 'Prazo' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(post).toHaveBeenCalledWith(
    '/message-templates',
    expect.objectContaining({ name: 'Prazo', body: 'O prazo corre.' }),
  );
});

it('a resposta rápida só com anexo mostra o arquivo e muda de nome sem texto', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({ id: 'q3' } as never);
  const attachment = { name: 'tabela.pdf' };
  mockGet({
    '/message-templates': [{ id: 'q3', kind: 'QUICK', name: 'Tabela', subject: null, body: '', attachment }],
  });
  mount(<QuickRepliesTab />);
  expect(await screen.findByText('tabela.pdf')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Editar Tabela' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Editar resposta rápida' }));
  expect(dialog.getByText('tabela.pdf')).toBeTruthy();
  expect(dialog.getByRole<HTMLTextAreaElement>('textbox', { name: /^Texto/ }).maxLength).toBe(1024);
  fireEvent.change(dialog.getByRole('textbox', { name: /^Nome/ }), { target: { value: 'Honorários' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      '/message-templates/q3',
      expect.objectContaining({ name: 'Honorários', body: '' }),
    ),
  );
});
