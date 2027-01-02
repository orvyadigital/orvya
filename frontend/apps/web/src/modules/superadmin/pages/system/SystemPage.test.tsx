import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import SystemPage from './SystemPage';
import type { Dashboard, Release, SystemData } from './types';

const auth = vi.hoisted(() => ({ role: 'SUPER_ADMIN' }));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: {
      id: 'admin',
      platformRole: auth.role,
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
  auth.role = 'SUPER_ADMIN';
});

const RELEASE: Release = {
  id: 'r1',
  version: '1.0.2',
  previousVersion: '1.0.1',
  notes: 'Ajuste no login',
  status: 'SUCCESS',
  statusLabel: 'Concluída',
  log: '==> ok',
  requestedBy: 'Ana',
  createdAt: '2026-11-10T10:00:00.000Z',
  startedAt: null,
  finishedAt: null,
};
const SYSTEM: SystemData = {
  version: {
    current: '1.0.2',
    gitSha: 'abc1234',
    laravel: '12.0.0',
    php: '8.4.0',
    environment: 'production',
    debug: false,
  },
  deployAgent: false,
  hostAgent: true,
  actions: [
    { key: 'clear-cache', label: 'Limpar cache' },
    { key: 'restart-workers', label: 'Reiniciar as filas' },
    { key: 'retry-failed', label: 'Reprocessar tarefas com falha' },
  ],
  errors: [
    {
      at: '2026-11-11T10:00:00.000Z',
      level: 'ERROR',
      message: 'Falha ao gerar relatório',
      exception: 'RuntimeException',
    },
    {
      at: '2026-11-11T11:00:00.000Z',
      level: 'ERROR',
      message: 'Falha ao gerar relatório',
      exception: 'RuntimeException',
    },
  ],
  releases: [RELEASE],
  active: null,
  releaseNotes: null,
  executor: { available: false },
  github: { enabled: true, configured: false },
};
const DASHBOARD: Dashboard = {
  cards: [],
  pending: [],
  services: [
    { key: 'database', label: 'Banco de dados', status: 'ok', detail: 'PostgreSQL' },
    { key: 'worker', label: 'Filas', status: 'warning', detail: '1 com falha' },
  ],
  maintenance: { enabled: false, message: null },
};
const JOBS = {
  total: 1,
  items: [{ id: 'j1', name: 'mail.send', error: 'Caixa cheia', createdAt: '2026-11-11T10:00:00.000Z' }],
};

function open(
  path = '/superadmin/system',
  { system = SYSTEM, dashboard = DASHBOARD }: { system?: SystemData; dashboard?: Dashboard } = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  clients.push(client);
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/superadmin/system') return system as never;
    if (url === '/superadmin/dashboard') return dashboard as never;
    if (url === '/superadmin/system/failed-jobs') return JOBS as never;
    if (url === '/superadmin/system/releases/status')
      return { version: '1.0.2', active: system.active } as never;
    throw new Error(`GET inesperado: ${url}`);
  });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <FeedbackProvider>
          <SystemPage />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Sistema do Orvya', () => {
  it('mostra serviços, instalação, erros repetidos numa linha só e tarefas com falha', async () => {
    open();
    await screen.findByText('Agente de troca de versão não instalado');
    const installation = within(screen.getByRole('region', { name: 'Instalação' }));
    expect(installation.getByText('1.0.2')).toBeTruthy();
    expect(installation.getByText('abc1234')).toBeTruthy();
    const errors = within(screen.getByRole('region', { name: 'Últimos erros' }));
    expect(errors.getAllByText('Falha ao gerar relatório')).toHaveLength(1);
    expect(errors.getByText('2 vezes')).toBeTruthy();
    const services = within(await screen.findByRole('region', { name: 'Serviços' }));
    expect(services.getByText('PostgreSQL')).toBeTruthy();
    expect(services.getByText('1 com falha')).toBeTruthy();
    expect(screen.getByText('mail.send')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Alterar versão' })).toBeTruthy();
  });

  it('o histórico de versões abre as notas na própria linha', async () => {
    open('/superadmin/system?tab=versions');
    fireEvent.click(await screen.findByRole('button', { name: /1\.0\.2.*antes 1\.0\.1/ }));
    expect(screen.getByText('Ajuste no login')).toBeTruthy();
    expect(screen.getByText('==> ok')).toBeTruthy();
  });

  it('reprocessar uma tarefa é direto; descartar pede confirmação', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ message: 'Tarefa de volta à fila.' } as never);
    const del = vi.spyOn(api, 'del').mockResolvedValue(undefined as never);
    open();
    fireEvent.click(await screen.findByRole('button', { name: 'Reprocessar mail.send' }));
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/superadmin/system/failed-jobs/j1/retry', undefined),
    );
    await waitFor(() =>
      expect(
        (screen.getByRole('button', { name: 'Descartar mail.send' }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Descartar mail.send' }));
    const dialog = await screen.findByRole('dialog');
    expect(del).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Descartar tarefa' }));
    await waitFor(() => expect(del).toHaveBeenCalledWith('/superadmin/system/failed-jobs/j1'));
  });

  it('com uma troca em andamento, mostra o pedido e espera para pedir outra', async () => {
    const active: Release = {
      ...RELEASE,
      id: 'r2',
      version: '1.0.3',
      previousVersion: '1.0.2',
      status: 'PENDING',
      statusLabel: 'Na fila',
      log: null,
    };
    open(undefined, { system: { ...SYSTEM, deployAgent: true, active } });
    await screen.findByText('Troca de versão: 1.0.2 → 1.0.3');
    expect(screen.getByRole('button', { name: 'Cancelar pedido' })).toBeTruthy();
    // Desligado com o motivo à vista: o botão segue no teclado, com `aria-disabled`.
    expect(screen.getByRole('button', { name: 'Alterar versão' }).getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByText('Agente de troca de versão não instalado')).toBeNull();
  });

  it('o serviço de Integrações aparece sem o atalho para quem não tem a área dela', async () => {
    const mail = { label: 'E-mail', status: 'off' as const, detail: 'Não configurado' };
    const services = [
      ...DASHBOARD.services!,
      { key: 'mail', ...mail, link: '/superadmin/integrations/smtp' },
    ];
    open(undefined, { dashboard: { ...DASHBOARD, services } });
    const card = within(await screen.findByRole('region', { name: 'Serviços' }));
    expect(card.getByText('Não configurado')).toBeTruthy();
    expect(card.queryByRole('link')).toBeNull();
  });

  it('avisa da manutenção ligada, com o caminho para desligar', async () => {
    open(undefined, { dashboard: { ...DASHBOARD, maintenance: { enabled: true, message: null } } });
    await screen.findByText('Modo manutenção ativo');
    expect(screen.getByRole('link', { name: 'Configurações › Manutenção' }).getAttribute('href')).toBe(
      '/superadmin/settings?tab=maintenance',
    );
  });

  it('quem só consulta vê tudo, sem as ações', async () => {
    auth.role = 'SUPPORT';
    open();
    await screen.findByText('mail.send');
    await screen.findByText('Falha ao gerar relatório');
    for (const name of ['Alterar versão', 'Limpar', /Reprocessar/, /Descartar/, /Ações/])
      expect(screen.queryByRole('button', { name })).toBeNull();
  });
});
