import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { ConversationDetail, MetaTemplate } from './api';
import { TemplateList } from './TemplateList';

vi.mock('@/lib/auth', () => ({
  ME_KEY: ['auth', 'me'],
  usePerms: () => ({ can: () => true, readOnly: false }),
}));

const template = (id: string, title: string, body: string, extra: Partial<MetaTemplate> = {}) =>
  ({
    id,
    name: id,
    title,
    body,
    status: 'APPROVED',
    header: null,
    footer: null,
    buttons: [],
    variables: [],
    sendable: true,
    ...extra,
  }) as unknown as MetaTemplate;
const TEMPLATES = [
  template('t1', 'Retomar conversa', 'Olá, {{nome}}! Podemos continuar?', { variables: ['nome'] }),
  template('t2', 'Lembrete de audiência', 'Sua audiência é amanhã.'),
  template('t3', 'Em análise', 'Ainda não.', { sendable: false, status: 'PENDING' }),
];
const conversation = { id: 'c1', connectionId: 'n1', name: 'Ana' } as ConversationDetail;
const clients: QueryClient[] = [];

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  vi.spyOn(api, 'get').mockResolvedValue({ items: TEMPLATES, syncedAt: null } as never);
});
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

function setup() {
  const onClose = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter>
          <TemplateList conversation={conversation} onClose={onClose} />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return { onClose, list: screen.getByRole('listbox', { name: 'Modelos' }) };
}

it('lista só os aprovados, sem pesquisa, e escolhe com as setas e Enter, sem enviar', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({} as never);
  const { list } = setup();
  expect(await screen.findAllByRole('option')).toHaveLength(2);
  expect(screen.queryByRole('combobox')).toBeNull();
  await waitFor(() => expect(document.activeElement).toBe(list));
  fireEvent.keyDown(list, { key: 'ArrowDown' });
  fireEvent.keyDown(list, { key: 'Enter' });
  const dialog = await screen.findByRole('dialog', { name: 'Lembrete de audiência' });
  expect(dialog.textContent).toContain('Sua audiência é amanhã.');
  expect(post).not.toHaveBeenCalled();
});

it('o envio leva os campos, e Voltar reabre a lista', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ id: 'm1', status: 'SENT' } as never);
  const { onClose } = setup();
  fireEvent.click(await screen.findByRole('option', { name: /Retomar conversa/ }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Voltar' }));
  fireEvent.click(await screen.findByRole('option', { name: /Retomar conversa/ }));
  const dialog = await screen.findByRole('dialog');
  expect(dialog.textContent).toContain('Olá, Ana! Podemos continuar?');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Enviar' }));
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/whatsapp/conversations/c1/template',
      expect.objectContaining({ templateId: 't1', values: { nome: 'Ana' } }),
    ),
  );
  expect(onClose).toHaveBeenCalledWith(true);
});

it('o modelo novo começado pergunta antes de fechar', async () => {
  setup();
  fireEvent.click(await screen.findByRole('button', { name: 'Criar modelo' }));
  const dialog = await screen.findByRole('dialog', { name: 'Criar modelo' });
  fireEvent.change(within(dialog).getByRole('textbox', { name: /^Mensagem/ }), {
    target: { value: 'Olá, {{nome}}! Podemos continuar?' },
  });
  fireEvent.keyDown(document, { key: 'Escape' });
  const confirm = await screen.findByRole('dialog', { name: 'Descartar alterações?' });
  fireEvent.click(within(confirm).getByRole('button', { name: 'Descartar alterações' }));
  await screen.findByRole('listbox', { name: 'Modelos' });
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('Escape e o clique fora fecham a lista', async () => {
  const { onClose, list } = setup();
  await screen.findAllByRole('option');
  fireEvent.keyDown(list, { key: 'Escape' });
  expect(onClose).toHaveBeenLastCalledWith(true);
  fireEvent.pointerDown(document.body);
  expect(onClose).toHaveBeenCalledTimes(2);
});
