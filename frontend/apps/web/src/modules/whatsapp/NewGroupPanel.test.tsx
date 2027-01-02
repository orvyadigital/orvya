import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import type { ConnectionLite } from './api';
import { NewGroupPanel } from './NewGroupPanel';

const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

const CONTACTS = {
  items: [{ id: 'c1', name: 'Ana', phones: [{ type: 'WHATSAPP', number: '(11) 91234-5678' }] }],
  nextCursor: null,
};
const write = (value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: /^Nome do grupo/ }), { target: { value } });
const button = (label: string) => screen.getByRole('button', { name: label }) as HTMLButtonElement;
const keyOf = (call: unknown[]) =>
  (call[3] as { headers: Record<string, string> }).headers['Idempotency-Key'];

it('criar de novo depois de uma falha manda a mesma chave, e outro nome manda outra', async () => {
  vi.spyOn(api, 'get').mockResolvedValue(CONTACTS as never);
  const post = vi.spyOn(api, 'post').mockRejectedValue(new ApiError(502, 'UPSTREAM', 'Sem resposta'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter>
          <NewGroupPanel
            connections={[{ id: 'n1', name: 'Recepção', groups: true } as ConnectionLite]}
            onBack={vi.fn()}
            onOpen={vi.fn()}
          />
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByText('Ana'));
  fireEvent.click(button('Avançar'));
  write('Família Silva');
  const create = async (times: number) => {
    await waitFor(() => expect(button('Criar grupo').disabled).toBe(false));
    fireEvent.click(button('Criar grupo'));
    await waitFor(() => expect(post).toHaveBeenCalledTimes(times));
  };
  await create(1);
  await screen.findByText('Sem resposta');
  await create(2);
  expect(post.mock.calls[1][1]).toEqual({
    connectionId: 'n1',
    subject: 'Família Silva',
    phones: ['(11) 91234-5678'],
  });
  const [first, second] = post.mock.calls.map(keyOf);
  expect(first).toMatch(/^[0-9a-f-]{36}$/);
  expect(second).toBe(first);
  write('Obra');
  await create(3);
  expect(keyOf(post.mock.calls[2])).not.toBe(first);
});
