import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import { ClaudeSettings } from './ClaudeSettings';

vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  usePerms: () => ({ can: () => true }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('abre a página do Claude numa janela e conecta com o código colado', async () => {
  const off = { enabled: true, connected: false, status: null, tokenLast4: null, connectedAt: null };
  const on = {
    ...off,
    connected: true,
    status: 'ACTIVE',
    tokenLast4: 'fim9',
    connectedAt: '2026-12-31T12:00:00Z',
  };
  const popup = { closed: false, close: vi.fn(), location: { href: '' } };
  const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
  vi.spyOn(api, 'get').mockResolvedValue(off as never);
  const post = vi
    .spyOn(api, 'post')
    .mockImplementation(
      async (path) =>
        (path.endsWith('/start') ? { url: 'https://claude.ai/oauth/authorize?teste' } : on) as never,
    );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FeedbackProvider>
        <ClaudeSettings />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Conectar o Claude' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
  expect(open).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Continuar no Claude' }));
  expect(open).toHaveBeenCalledTimes(1);
  const field = await screen.findByLabelText(/Código do Claude/);
  expect(screen.getByText('Etapa 3 de 3')).toBeTruthy();
  expect(popup.location.href).toBe('https://claude.ai/oauth/authorize?teste');

  const confirm = screen.getByRole('button', { name: 'Conectar' }) as HTMLButtonElement;
  fireEvent.change(field, { target: { value: 'so-metade' } });
  expect(confirm.disabled).toBe(true);
  fireEvent.change(field, { target: { value: ' codigo#estado ' } });
  fireEvent.click(confirm);
  expect(await screen.findByText('Conta do Claude')).toBeTruthy();
  expect(post).toHaveBeenLastCalledWith('/captain/claude/connection/code', { code: 'codigo#estado' });
  await waitFor(() => expect(popup.close).toHaveBeenCalled());
});
