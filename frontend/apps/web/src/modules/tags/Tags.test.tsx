import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { Badge, FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import TagsTab from '../admin/TagsTab';
import { TAG_COLORS, tagBadgeClass } from './api';
import { TagChoiceModal } from './BulkTagModal';
import { TagPicker } from './TagPicker';

const permissions = vi.hoisted(() => ({ readOnly: false, can: () => true }));
vi.mock('@/lib/auth', () => ({ usePerms: () => permissions }));

const TAGS = [
  { id: 'vip', name: 'VIP', color: 'amber', usage: { CONTACT: 2, MATTER: 1, CONSULTATION: 0 } },
  { id: 'ind', name: 'Indicação', color: 'green', usage: { CONTACT: 0, MATTER: 0, CONSULTATION: 0 } },
];
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
  permissions.readOnly = false;
});

function renderUi(ui: React.ReactNode, tags: unknown[] | Error = TAGS) {
  const get = vi.spyOn(api, 'get');
  if (tags instanceof Error) get.mockRejectedValue(tags);
  else get.mockResolvedValue(tags as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

it('na ficha, marca e desmarca etiquetas e grava na hora', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({ tagIds: ['vip', 'ind'] } as never);
  renderUi(<TagPicker entity="MATTER" id="m1" tags={[{ id: 'vip', name: 'VIP', color: 'amber' }]} />);
  expect(screen.getByText('VIP')).toBeTruthy();
  // Só o ícone; o nome acessível traz a quantidade de etiquetas.
  fireEvent.click(screen.getByRole('button', { name: 'Etiquetas (1)' }));
  const group = await screen.findByRole('group', { name: 'Etiquetas' });
  expect(within(group).getByRole('checkbox', { name: 'VIP' }).getAttribute('aria-checked')).toBe('true');
  fireEvent.click(within(group).getByRole('checkbox', { name: 'Indicação' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith('/tags/assign', { entity: 'MATTER', id: 'm1', tagIds: ['vip', 'ind'] }),
  );
  expect(screen.getByRole('link', { name: 'Gerenciar etiquetas' }).getAttribute('href')).toBe(
    '/app/config/tags',
  );
});

it.each([
  { where: 'a ficha', ui: <TagPicker entity="MATTER" id="m1" tags={[]} /> },
  {
    where: 'a janela',
    ui: <TagChoiceModal entity="MATTER" records={[[]]} onConfirm={vi.fn()} onClose={vi.fn()} />,
  },
])('se a lista de etiquetas não vem, $where deixa buscar de novo, sem dizer que não há nenhuma', async ({ ui }) => {
  renderUi(ui, new ApiError(500, 'INTERNAL_ERROR', 'Não deu para ler as etiquetas.'));
  const opener = screen.queryByRole('button', { name: 'Etiquetar' });
  if (opener) fireEvent.click(opener);
  const retry = await screen.findByRole('button', { name: 'Tentar novamente' });
  expect(screen.queryByText(/Nenhuma etiqueta/)).toBeNull();
  vi.spyOn(api, 'get').mockResolvedValue(TAGS as never);
  fireEvent.click(retry);
  expect(await screen.findByRole('checkbox', { name: 'VIP' })).toBeTruthy();
});

it('no escritório somente leitura, a ficha só mostra as etiquetas', () => {
  permissions.readOnly = true;
  renderUi(<TagPicker entity="CONTACT" id="c1" tags={[{ id: 'vip', name: 'VIP', color: 'amber' }]} />);
  expect(screen.getByText('VIP')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Etiquet/ })).toBeNull();
});

it('Configurações › Etiquetas lista o uso e cadastra uma etiqueta nova', async () => {
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ id: 'new', name: 'Inadimplente', color: 'red' } as never);
  renderUi(<TagsTab />);
  expect(await screen.findByText('2 contatos · 1 processo')).toBeTruthy();
  expect(screen.getByText('Sem uso')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Nova etiqueta' }));
  const dialog = await screen.findByRole('dialog', { name: 'Nova etiqueta' });
  fireEvent.change(within(dialog).getByLabelText(/Nome/), { target: { value: 'Inadimplente' } });
  fireEvent.click(within(dialog).getByRole('radio', { name: 'Vermelho' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/tags', { name: 'Inadimplente', color: 'red' }));
});

it('a etiqueta usada só nas conversas do WhatsApp conta no uso, e a exclusão fala delas', async () => {
  const usage = { CONTACT: 0, MATTER: 0, CONSULTATION: 0, CONVERSATION: 80 };
  renderUi(<TagsTab />, [{ id: 'urg', name: 'Urgente', color: 'red', usage }]);
  expect(await screen.findByText('80 conversas')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Excluir Urgente' }));
  expect((await screen.findByRole('dialog')).textContent).toContain('atendimentos e conversas');
});

it('depois de gravar, a ficha volta a seguir o servidor, inclusive a mudança de outra pessoa', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({ tagIds: ['vip', 'ind'] } as never);
  vi.spyOn(api, 'get').mockResolvedValue(TAGS as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const vip = { id: 'vip', name: 'VIP', color: 'amber' as const };
  const ind = { id: 'ind', name: 'Indicação', color: 'green' as const };
  const ui = (tags: { id: string; name: string; color: 'amber' | 'green' }[]) => (
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter>
          <TagPicker entity="CONTACT" id="c1" tags={tags} />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(ui([vip]));
  // Só o ícone; o nome acessível traz a quantidade de etiquetas.
  fireEvent.click(screen.getByRole('button', { name: 'Etiquetas (1)' }));
  const group = await screen.findByRole('group', { name: 'Etiquetas' });
  fireEvent.click(within(group).getByRole('checkbox', { name: 'Indicação' }));
  await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
  // O registro volta do servidor com a gravação; depois, outra pessoa tira o VIP.
  rerender(ui([vip, ind]));
  rerender(ui([ind]));
  await waitFor(() =>
    expect(within(group).getByRole('checkbox', { name: 'VIP' }).getAttribute('aria-checked')).toBe('false'),
  );
  // A próxima marcação parte do que está gravado, e não da seleção antiga.
  fireEvent.click(within(group).getByRole('checkbox', { name: 'VIP' }));
  await waitFor(() =>
    expect(put).toHaveBeenLastCalledWith('/tags/assign', {
      entity: 'CONTACT',
      id: 'c1',
      tagIds: ['ind', 'vip'],
    }),
  );
});

it('etiquetar: as caixas vêm com as etiquetas atuais; marcar acrescenta, desmarcar tira e a parcial só muda se clicada', () => {
  vi.spyOn(api, 'get').mockResolvedValue(TAGS as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const onConfirm = vi.fn();
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter>
          <TagChoiceModal
            entity="CONTACT"
            records={[['vip', 'ind'], ['vip']]}
            onConfirm={onConfirm}
            onClose={vi.fn()}
          />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return screen.findByRole('checkbox', { name: 'VIP' }).then((vip) => {
    const ind = screen.getByRole('checkbox', { name: 'Indicação' });
    expect(vip.getAttribute('aria-checked')).toBe('true');
    expect(ind.getAttribute('aria-checked')).toBe('mixed');
    expect((screen.getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(vip);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(onConfirm).toHaveBeenLastCalledWith({ add: [], remove: ['vip'] });
    fireEvent.click(ind);
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(onConfirm).toHaveBeenLastCalledWith({ add: ['ind'], remove: ['vip'] });
  });
});

it('a etiqueta clicável mantém a própria cor no hover, em vez do véu quase transparente do selo comum', () => {
  for (const { value } of TAG_COLORS) {
    render(
      <Badge asChild className={tagBadgeClass(value)}>
        <button type="button">{value}</button>
      </Badge>,
    );
    const { className } = screen.getByRole('button', { name: value });
    expect(className).not.toContain(':hover]:bg-current/10');
    expect(className).toContain(`:hover]:${tagBadgeClass(value).split(' ')[0]}`);
  }
});
