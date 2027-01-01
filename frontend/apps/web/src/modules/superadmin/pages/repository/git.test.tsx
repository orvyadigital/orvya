import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import { GitOperations } from './git';
import type { GitHubConfig } from '../integrations/types';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: {
      id: 'admin',
      platformRole: 'SUPER_ADMIN',
      email: 'admin@example.test',
      platformAreas: ['OPERATIONS'],
      isPrimarySuperAdmin: false,
    },
    memberships: [],
  }),
}));
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

function wrap(node: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>{node}</FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('commit, envio e pull do GitHub', () => {
  const config = (extra: Partial<GitHubConfig> = {}): GitHubConfig => ({
    enabled: true,
    configured: true,
    tokenMasked: '••••abcd',
    tokenSource: 'db',
    lastTest: null,
    repository: {
      checkedAt: new Date().toISOString(),
      isRepo: true,
      branch: 'main',
      remoteUrl: 'https://github.com/x/y',
      head: 'abc1234 msg',
      pending: 2,
      files: ['a.php', 'b.php'],
      ahead: 0,
      behind: 0,
      problem: null,
      error: null,
    },
    executor: { available: true },
    ...extra,
  });

  it('ficam visíveis mesmo sem o executor, desligados e com o motivo', () => {
    wrap(<GitOperations config={config({ executor: { available: false }, repository: null })} />);
    expect((screen.getByRole('button', { name: 'Criar commit' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Enviar ao GitHub' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText(/executor do repositório não está em execução/)).toBeTruthy();
  });

  it('com alterações pendentes, o commit pede a mensagem e o envio espera o commit', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      id: 't1',
      kind: 'git.commit',
      status: 'QUEUED',
      result: null,
      error: null,
      createdAt: '',
      finishedAt: null,
    } as never);
    vi.spyOn(api, 'get').mockResolvedValue({
      id: 't1',
      kind: 'git.commit',
      status: 'QUEUED',
      result: null,
      error: null,
      createdAt: '',
      finishedAt: null,
    } as never);
    wrap(<GitOperations config={config()} summary />);
    expect(screen.getByText('2 alterações sem commit')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Enviar ao GitHub' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect((screen.getByRole('button', { name: 'Criar commit' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Mensagem do commit'), {
      target: { value: '  Ajusta o total  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Criar commit' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Criar commit' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/superadmin/integrations/github/tasks', {
        kind: 'git.commit',
        message: 'Ajusta o total',
      }),
    );
  });

  it('"Trazer do GitHub" só aparece com a opção de pull e espera o commit das alterações pendentes', () => {
    wrap(<GitOperations config={config()} summary />);
    expect(screen.queryByRole('button', { name: 'Trazer do GitHub' })).toBeNull();
    cleanup();
    wrap(<GitOperations config={config()} summary pull />);
    expect((screen.getByRole('button', { name: 'Trazer do GitHub' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });

  it('com o GitHub à frente, traz os commits sem enviar nada', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({
      id: 't2',
      kind: 'git.pull',
      status: 'QUEUED',
      result: null,
      error: null,
      createdAt: '',
      finishedAt: null,
    } as never);
    vi.spyOn(api, 'get').mockResolvedValue({
      id: 't2',
      kind: 'git.pull',
      status: 'QUEUED',
      result: null,
      error: null,
      createdAt: '',
      finishedAt: null,
    } as never);
    const base = config().repository!;
    wrap(
      <GitOperations
        config={config({ repository: { ...base, pending: 0, files: [], behind: 3 } })}
        summary
        pull
      />,
    );
    expect(screen.getByText('3 commits do GitHub a integrar')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Trazer do GitHub' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/3 commits novos no GitHub/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Trazer do GitHub' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/superadmin/integrations/github/tasks', { kind: 'git.pull' }),
    );
  });
});
