import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { Connection } from './api';
import { WhatsAppSettings } from './WhatsAppSettings';

// A janela da Meta não abre no teste.
vi.mock('./embeddedSignup', () => ({ loadSdk: async () => ({}), openSignup: vi.fn() }));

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
