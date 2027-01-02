import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiError, api } from '@/lib/api';
import { ContactCaptainCard, PublicationCaptainCard } from './CaptainCards';
import type { ContactInsights } from './api';

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

const STATUS = { available: true, ready: true, canUse: true, reason: null, features: { matters: true } };
const EMPTY: ContactInsights = {
  insight: null,
  pending: [
    {
      id: 'a1',
      type: 'DEADLINE',
      title: 'Réplica',
      date: '2026-12-14',
      overdue: true,
      link: '/app/calendar?activity=a1',
    },
  ],
  overdueCharges: [
    { id: 'b1', number: 7, dueDate: '2026-12-06', value: '350.00', link: '/app/financial/bills/b1' },
  ],
};
const GENERATED: ContactInsights = {
  ...EMPTY,
  insight: {
    topics: [
      {
        title: 'Prazo de réplica vencido',
        detail: 'A réplica venceu.',
        action: 'Conferir se a réplica foi protocolada',
        sources: [{ type: 'MATTER', id: 'm1', label: 'Maria x Banco', link: '/app/matters/m1' }],
      },
    ],
    notes: [],
    model: 'x',
    at: '2026-12-16T12:00:00.000Z',
  },
};

/** Mostra o cartão de um registro e devolve como trocar de ficha sem sair da página. */
function mount(
  stored: unknown,
  features: object = STATUS,
  card: (id: string) => ReactNode = (id) => <ContactCaptainCard contactId={id} />,
) {
  vi.spyOn(api, 'get').mockImplementation(((path: string) =>
    Promise.resolve(path === '/captain/status' ? features : stored)) as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const page = (id: string) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>{card(id)}</FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(page('c1'));
  return (id: string) => rerender(page(id));
}

/** Um pedido que só termina quando o teste manda. */
function holdPost() {
  const held = {} as { finish: (data: unknown) => void; fail: (error: Error) => void };
  const post = vi.spyOn(api, 'post').mockImplementation((() =>
    new Promise((finish, fail) => Object.assign(held, { finish, fail }))) as never);
  return { post, held };
}

it('mostra só o botão antes de gerar e, depois, os tópicos, as pendências e as cobranças', async () => {
  mount(EMPTY);
  const generate = await screen.findByRole('button', { name: 'Gerar insights do cliente' });
  expect(screen.queryByText('Réplica')).toBeNull();
  const post = vi.spyOn(api, 'post').mockResolvedValue(GENERATED as never);
  fireEvent.click(generate);
  await waitFor(() => expect(post).toHaveBeenCalledWith('/captain/tasks/contacts/c1', {}));
  expect(await screen.findByText('Prazo de réplica vencido')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Maria x Banco' }).getAttribute('href')).toBe('/app/matters/m1');
  expect(screen.getByRole('button', { name: 'Refazer' })).toBeTruthy();
  expect(screen.getByText('Réplica')).toBeTruthy();
  expect(screen.getByText('Vencida')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Fatura 7' }).getAttribute('href')).toBe('/app/financial/bills/b1');
});

it('o que foi pedido para um cliente fica com ele quando a pessoa troca de ficha no meio', async () => {
  const show = mount(EMPTY);
  const { post, held } = holdPost();
  const button = { name: 'Gerar insights do cliente' };
  const busy = () => screen.getByRole('button', button).getAttribute('aria-busy');
  fireEvent.click(await screen.findByRole('button', button));
  await waitFor(() => expect(busy()).toBe('true'));

  show('c2');
  expect((await screen.findByRole('button', button)).getAttribute('aria-busy')).toBeNull();
  // Quem volta encontra o pedido em andamento, em vez de pedir de novo.
  show('c1');
  expect(busy()).toBe('true');

  show('c2');
  await act(async () => held.finish(GENERATED));
  expect(busy()).toBeNull();
  expect(screen.queryByText('Prazo de réplica vencido')).toBeNull();
  show('c1');
  expect(screen.getByText('Prazo de réplica vencido')).toBeTruthy();
  expect(post).toHaveBeenCalledTimes(1);
});

it('o erro da leitura de uma publicação não aparece na seguinte', async () => {
  const show = mount({ triage: null }, { ...STATUS, features: { publications: true } }, (id) => (
    <PublicationCaptainCard publicationId={id} canAssign onAssign={vi.fn()} />
  ));
  const { held } = holdPost();
  const button = { name: 'Resumir e sugerir prazo' };
  fireEvent.click(await screen.findByRole('button', button));

  show('c2');
  expect((await screen.findByRole('button', button)).getAttribute('aria-busy')).toBeNull();
  await act(async () => held.fail(new ApiError(502, 'UPSTREAM_ERROR', 'O Orvya IA não respondeu.')));
  expect(screen.queryByText('O Orvya IA não respondeu.')).toBeNull();
  // Na primeira, ele explica o que houve, e dá para tentar de novo.
  show('c1');
  expect(screen.getByText('O Orvya IA não respondeu.')).toBeTruthy();
  expect(screen.getByRole('button', button).getAttribute('aria-busy')).toBeNull();
});

it('fica escondido quando o Orvya IA não tem a funcionalidade', async () => {
  mount(EMPTY, { ...STATUS, features: { matters: false } });
  await waitFor(() => expect(api.get).toHaveBeenCalled());
  expect(screen.queryByText('Réplica')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Gerar insights do cliente' })).toBeNull();
});
