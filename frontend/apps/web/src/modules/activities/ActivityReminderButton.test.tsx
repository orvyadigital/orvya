import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { getDraft, setDraft } from '@/modules/whatsapp/drafts';
import type { ActivityDetail } from './api';
import { ActivityReminderButton } from './ActivityReminderButton';

const access = vi.hoisted(() => ({ whatsapp: true }));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({ user: { id: 'u1' }, features: { whatsapp: access.whatsapp } }),
  usePerms: () => ({ readOnly: false, can: () => true }),
}));

const TEXT = '*Lembrete*\n\nTarefa: Enviar petição\nData: 20/11/2026\nProcesso/caso: Inventário';
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  access.whatsapp = true;
  setDraft('c1', '');
  vi.restoreAllMocks();
});

const number = (id: string, mode: string) => ({ id, name: id, mode, status: 'ACTIVE', suspended: false });
const conversation = (id: string, name: string) => ({
  id,
  connectionId: 'n1',
  name,
  phone: null,
  profileName: name,
  contact: null,
  windowEndsAt: null,
  lastMessageAt: '2026-12-28T12:00:00Z',
});
const CLIENT = { contactId: 'p1', contactName: 'Ana Souza', isClient: true, isMainClient: true };
const Where = () => <output data-testid="where">{useLocation().pathname}</output>;
const where = () => screen.getByTestId('where').textContent;

interface Answers {
  parties?: object[];
  client?: object[];
  recent?: object[];
  phones?: object[];
  numbers?: string[];
  mode?: string;
  /** Modelos do número: a lista guardada e a lida de novo na Meta. */
  templates?: object[][];
}

/** `client`: as conversas do cliente do processo; `recent`: as da janela de escolha. */
async function setup({
  parties = [CLIENT],
  client = [],
  recent = [],
  phones = [],
  numbers = ['n1'],
  mode = 'QR',
  templates = [[]],
}: Answers) {
  const post = vi.spyOn(api, 'post').mockResolvedValue(conversation('c1', 'Ana Souza') as never);
  vi.spyOn(api, 'get').mockImplementation((async (
    path: string,
    query?: { contactId?: string; refresh?: 1 },
  ) => {
    if (path === '/whatsapp/summary') return { connections: numbers.map((id) => number(id, mode)) };
    if (path.endsWith('/templates')) return { items: templates[query?.refresh ? 1 : 0] ?? [] };
    if (path === '/matters/m1') return { parties };
    if (path === '/messages/context') return { phones };
    return { items: query?.contactId ? client : recent, nextCursor: null };
  }) as never);
  const open = vi.spyOn(window, 'open').mockReturnValue(null);
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(queries);
  render(
    <QueryClientProvider client={queries}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={['/app/workspace']}>
          <ActivityReminderButton
            activity={
              {
                type: 'TASK',
                title: 'Enviar petição',
                dueDate: '2026-11-20',
                matter: { id: 'm1', title: 'Inventário', parties: [] },
              } as unknown as ActivityDetail
            }
          />
          <Where />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Lembrar pelo WhatsApp' });
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  return { post, open };
}

it('abre a conversa do cliente do processo com o lembrete na caixa, sem enviar', async () => {
  setDraft('c1', 'Bom dia!');
  const { post, open } = await setup({ client: [conversation('c1', 'Ana Souza')] });
  await waitFor(() => expect(where()).toBe('/app/crm/conversas/c1'));
  // O que a pessoa já escrevia nessa conversa continua lá.
  expect(getDraft('c1')).toBe(`Bom dia!\n\n${TEXT}`);
  expect(post).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
});

it('cliente sem conversa: começa uma pelo celular do cadastro, também sem enviar', async () => {
  const { post } = await setup({
    phones: [
      { number: '(41) 3333-4444', type: 'HOME' },
      { number: '(41) 99999-8888', type: 'WHATSAPP' },
    ],
  });
  await waitFor(() => expect(where()).toBe('/app/crm/conversas/c1'));
  expect(post.mock.calls).toEqual([
    ['/whatsapp/conversations', { connectionId: 'n1', phone: '(41) 99999-8888', contactId: 'p1' }],
  ]);
  expect(getDraft('c1')).toBe(TEXT);
});

it('processo sem cliente marcado: a pessoa escolhe a conversa', async () => {
  const { post } = await setup({
    parties: [{ ...CLIENT, isClient: false, isMainClient: false }],
    recent: [conversation('c1', 'Bruno')],
  });
  fireEvent.click(await screen.findByRole('button', { name: /Bruno/ }));
  await waitFor(() => expect(where()).toBe('/app/crm/conversas/c1'));
  expect(getDraft('c1')).toBe(TEXT);
  expect(post).not.toHaveBeenCalled();
});

it('com mais de um número e sem conversa, a pessoa diz por qual número começa', async () => {
  const { post } = await setup({
    numbers: ['n1', 'n2'],
    phones: [{ number: '(41) 99999-8888', type: 'WHATSAPP' }],
  });
  expect(await screen.findByText(/ainda não tem conversa/)).toBeTruthy();
  expect(post).not.toHaveBeenCalled();
  expect(where()).toBe('/app/workspace');
});

const REMINDER = {
  id: 't1',
  title: 'Lembrete de atividade, com processo',
  body: '*Lembrete*\n\n{{atividade}}\nData: {{data}}\nProcesso: {{processo}}\n\nEm caso de dúvida, responda.',
  header: null,
  footer: null,
  buttons: [],
  variables: ['atividade', 'data', 'processo'],
  reminder: true,
  sendable: true,
};

it('número da API oficial: a pessoa escolhe o contato, e o modelo aprovado vem preenchido', async () => {
  const { post } = await setup({
    mode: 'COEXISTENCE',
    client: [conversation('c1', 'Ana Souza')],
    recent: [conversation('c1', 'Ana Souza')],
    templates: [[REMINDER]],
  });
  fireEvent.click(await screen.findByRole('button', { name: /Ana Souza/ }));
  const field = await screen.findByRole<HTMLInputElement>('textbox', { name: /Atividade/ });
  expect(field.value).toBe('Tarefa: Enviar petição');
  expect(screen.getByText(/Processo: Inventário/)).toBeTruthy();
  expect(post).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/whatsapp/conversations/c1/template',
      expect.objectContaining({
        templateId: 't1',
        values: { atividade: 'Tarefa: Enviar petição', data: '20/11/2026', processo: 'Inventário' },
      }),
    ),
  );
  expect(where()).toBe('/app/crm/conversas/c1');
  expect(getDraft('c1')).toBe('');
});

it('número da API oficial sem modelo aprovado: relê na Meta e deixa o texto na caixa', async () => {
  const { post } = await setup({
    mode: 'CLOUD',
    recent: [conversation('c1', 'Ana Souza')],
    templates: [[{ ...REMINDER, sendable: false }], []],
  });
  fireEvent.click(await screen.findByRole('button', { name: /Ana Souza/ }));
  await waitFor(() => expect(where()).toBe('/app/crm/conversas/c1'));
  expect(getDraft('c1')).toBe(TEXT);
  expect(post).not.toHaveBeenCalled();
});

it('sem WhatsApp conectado, abre a página do próprio WhatsApp com o lembrete', async () => {
  access.whatsapp = false;
  const { open } = await setup({});
  expect(open).toHaveBeenCalledTimes(1);
  const [url, ...rest] = open.mock.calls[0]!;
  expect(new URL(String(url)).origin).toBe('https://wa.me');
  expect(new URL(String(url)).searchParams.get('text')).toBe(TEXT);
  expect(rest).toEqual(['_blank', 'noopener,noreferrer']);
});
