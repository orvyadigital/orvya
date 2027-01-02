import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import type { OdsNotice } from '../odsign/Notices';
import type { SystemProps } from '../odsign/system/types';
import type { Dashboard, Resources, SystemData } from '../pages/system/types';
import GeneralDashboardPage from './GeneralDashboardPage';

const auth = vi.hoisted(() => ({ role: 'SUPER_ADMIN', areas: ['OPERATIONS', 'PLATFORM'] }));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: {
      id: 'admin',
      email: 'admin@example.test',
      platformRole: auth.role,
      platformAreas: auth.areas,
      isPrimarySuperAdmin: false,
    },
    memberships: [],
  }),
}));
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), response: vi.fn() }));
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, ...http } };
});

const RESOURCES: Resources = {
  cpu: { percent: 20, load: [0.5, 0.5, 0.5], cores: 4 },
  memory: { percent: 50, usedMb: 4096, totalMb: 8192 },
  disk: { percent: 40, usedGb: 40, totalGb: 100 },
  network: { rxBps: 0, txBps: 0, rxTotal: 0, txTotal: 0, interface: 'eth0', host: true },
  history: [],
};
const ORVYA_KEYS = ['api', 'database', 'redis', 'worker', 'scheduler', 'storage', 'mail', 'engine'];
const DASHBOARD: Dashboard = {
  cards: [{ key: 'mrr', label: 'Receita mensal', value: 1000, detail: null, link: '/', money: true }],
  pending: [],
  services: ORVYA_KEYS.map((key) => ({ key, label: key, status: 'ok', detail: `Orvya ${key}` })),
  integrations: [],
  maintenance: { enabled: false, message: null },
};
const SYSTEM: SystemData = {
  version: {
    current: '3.2.1',
    gitSha: null,
    laravel: '13',
    php: '8.4',
    environment: 'production',
    debug: false,
  },
  deployAgent: true,
  hostAgent: true,
  actions: [],
  errors: [],
  releases: [],
  active: null,
  releaseNotes: null,
  executor: { available: false },
  github: { enabled: false, configured: false },
};
const ok = { ok: true };
const ODS: SystemProps = {
  system: {
    health: {
      database: { ok: true, driver: 'pgsql' },
      cache: { ok: true, driver: 'redis' },
      queue: { ok: true, pending: 0, failed: 0 },
      scheduler: ok,
      storage: { ok: true, disk: 's3' },
    },
    details: {
      app_version: '1.0.9',
      laravel: '13',
      php: '8.5',
      environment: 'production',
      debug: false,
      maintenance: false,
      qpdf: true,
      gotenberg: true,
    },
    integrations: [{ type: 'mail', active: true, ok: true, last_error: null, tested_at: null, env: false }],
    errors: [],
    actions: {},
    maintenanceUrl: null,
    deployAgent: true,
    releaseAi: false,
    releases: [],
  },
  failedJobs: { total: 0, items: [] },
  proofs: { total: 0, items: [] },
};
/** O Painel do ODSign: cobrança atrasada é do negócio; mensagem que não saiu, do funcionamento. */
const HOME = {
  attention: [
    { key: 'overdue', label: 'Faturas vencidas', count: 4, detail: null, href: '/', tone: 'danger' },
  ],
};
const NOTICE: OdsNotice = {
  id: 9,
  type: 'platform.security',
  tone: 'danger',
  title: 'Cópia do banco não chegou ao S3',
  body: null,
  url: null,
  external: false,
  read: false,
  created_at: '2026-12-31T10:00:00Z',
};

interface Scenario {
  dashboard?: Partial<Dashboard>;
  system?: Partial<SystemData>;
  ods?: SystemProps | Error;
  home?: object;
  notices?: OdsNotice[];
  /** `waiting`: a pergunta ao ODSign ainda não voltou. */
  connection?: 'on' | 'off' | 'error' | 'waiting';
}
function open({ dashboard, system, ods = ODS, home = HOME, notices = [], connection = 'on' }: Scenario = {}) {
  const replies: Record<string, unknown> = {
    '/superadmin/dashboard': { ...DASHBOARD, ...dashboard },
    '/superadmin/system': { ...SYSTEM, ...system },
    '/superadmin/system/resources': RESOURCES,
    '/superadmin/odsign':
      connection === 'waiting'
        ? new Promise(() => undefined)
        : {
            state: connection,
            modules: ['system'],
            url: 'https://odsign.test',
            message: connection === 'error' ? 'O ODSign não respondeu.' : null,
          },
    '/superadmin/odsign/data/avisos': { items: notices, next: null, unread: notices.length },
    '/superadmin/odsign/data/dashboard': ods instanceof Error ? ods : { props: ods },
    '/superadmin/odsign/data': { props: home },
  };
  http.get.mockImplementation(async (path: string) => {
    if (!(path in replies)) throw new Error(`GET inesperado: ${path}`);
    if (replies[path] instanceof Error) throw replies[path];
    return replies[path];
  });
  http.post.mockResolvedValue({ message: 'Feito.' });
  http.response.mockResolvedValue({ json: async () => ({ ok: true, message: 'Feito.', flash: {} }) });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>
          <GeneralDashboardPage />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, replies };
}
const region = async (name: string) => within(await screen.findByRole('region', { name }));

// A tela espera seis leituras, em duas levas: 1 s é pouco com a máquina ocupada.
beforeAll(() => configure({ asyncUtilTimeout: 5000 }));
afterAll(() => configure({ asyncUtilTimeout: 1000 }));
beforeEach(() => {
  auth.role = 'SUPER_ADMIN';
  auth.areas = ['OPERATIONS', 'PLATFORM'];
  Object.values(http).forEach((f) => f.mockReset());
});
afterEach(cleanup);

describe('Painel geral', () => {
  it('mostra o uso da máquina e o que pede atenção, sem nada do negócio de cada app', async () => {
    open();
    expect(await screen.findByText('Tudo funcionando')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Uso do servidor' })).toBeTruthy();
    expect((await region('Precisa de atenção')).getByText('Tudo em dia')).toBeTruthy();
    expect(await region('Últimos erros')).toBeTruthy();
    // Serviços, versões e dados da máquina ficam em Sistema e em Servidor.
    expect(screen.queryByRole('table')).toBeNull();
    for (const name of ['Versões', 'Servidor', 'Funcionamento'])
      expect(screen.queryByRole('region', { name })).toBeNull();
    for (const business of [/Receita/, /Faturas vencidas/]) expect(screen.queryByText(business)).toBeNull();
  });

  it('junta os problemas e os erros dos dois, dizendo de qual app é cada um', async () => {
    open({
      dashboard: {
        pending: [
          { kind: 'jobs', label: 'Tarefas', count: 2, detail: null, link: '/', tone: 'danger' },
          { kind: 'overdue', label: 'Cobranças vencidas', count: 5, detail: null, link: '/', tone: 'danger' },
          { kind: 'backup', label: 'Backup atrasado', count: 1, detail: null, link: '/', tone: 'danger' },
        ],
      },
      system: {
        errors: [{ at: '2026-12-31T10:00:00Z', level: 'ERROR', message: 'Falhou aqui', exception: null }],
      },
      ods: {
        ...ODS,
        system: {
          ...ODS.system,
          health: { ...ODS.system.health, scheduler: { ok: false, error: 'Parado há 10 min' } },
          errors: [{ at: '2026-12-31T11:00:00Z', level: 'ERROR', message: 'Falhou lá', exception: null }],
        },
      },
      notices: [NOTICE, { ...NOTICE, id: 10, read: true, title: 'Já lido' }],
    });
    expect(await screen.findByText('4 pontos pedem atenção')).toBeTruthy();
    const attention = await region('Precisa de atenção');
    const items = attention.getAllByRole('listitem').map((li) => li.textContent);
    expect(items.filter((text) => /Tarefas com falha.*Orvya/.test(text ?? ''))).toHaveLength(1);
    expect(items.filter((text) => /Backup atrasado.*Orvya/.test(text ?? ''))).toHaveLength(1);
    expect(
      items.filter((text) => /Agendador com falha.*ODSign.*Parado há 10 min/.test(text ?? '')),
    ).toHaveLength(1);
    expect(items.filter((text) => /Cópia do banco não chegou ao S3.*Servidor/.test(text ?? ''))).toHaveLength(
      1,
    );
    expect(attention.queryByText(/Cobranças vencidas|Já lido/)).toBeNull();
    const errors = (await region('Últimos erros')).getAllByRole('listitem').map((li) => li.textContent);
    expect(errors[0]).toMatch(/Falhou lá.*ODSign/);
    expect(errors[1]).toMatch(/Falhou aqui.*Orvya/);
  });

  it('o ponto leva à página dele só para quem a abre', async () => {
    const mail = { ...ODS.system.integrations[0], ok: false };
    const ods = {
      ...ODS,
      system: { ...ODS.system, integrations: [mail] },
      failedJobs: { total: 2, items: [] },
    };
    const page = (text: string) => screen.getByText(text).closest('a')?.getAttribute('href') ?? null;
    open({ ods });
    await screen.findByText('Integrações com erro');
    expect(page('Integrações com erro')).toBe('/superadmin/odsign/integrations');
    expect(page('Tarefas com falha')).toBe('/superadmin/odsign/system#jobs');
    cleanup();

    auth.areas = ['OPERATIONS'];
    open({ ods });
    await screen.findByText('Integrações com erro');
    for (const text of ['Integrações com erro', 'E-mail com falha']) expect(page(text), text).toBeNull();
    expect(page('Tarefas com falha')).toBe('/superadmin/odsign/system#jobs');
  });

  it('a correção pede confirmação e vai ao app certo', async () => {
    open({ ods: { ...ODS, failedJobs: { total: 2, items: [] } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Reprocessar: Tarefas com falha, ODSign' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Reprocessar as tarefas com falha?' }));
    expect(dialog.getByText('ODSign')).toBeTruthy();
    expect(http.response).not.toHaveBeenCalled();
    fireEvent.click(dialog.getByRole('button', { name: 'Reprocessar todas' }));
    await waitFor(() =>
      expect(http.response).toHaveBeenCalledWith(
        'POST',
        '/superadmin/odsign/data/sistema/acao/retry-failed',
        {},
      ),
    );
    expect(http.post).not.toHaveBeenCalled();
  });

  it('um app sem resposta vira um ponto de atenção e o outro continua na tela', async () => {
    open({ ods: new ApiError(503, 'ODSIGN_DOWN', 'ODSign fora do ar') });
    expect(await screen.findByText('ODSign sem resposta')).toBeTruthy();
    const attention = await region('Precisa de atenção');
    expect(attention.getByText('ODSign fora do ar')).toBeTruthy();
    expect(attention.queryByText('Orvya sem resposta')).toBeNull();
  });

  it('app que para de responder com a página aberta vira ponto de atenção, junto da última leitura', async () => {
    const { client, replies } = open({ ods: { ...ODS, failedJobs: { total: 2, items: [] } } });
    expect(await screen.findByText('1 ponto pede atenção')).toBeTruthy();
    const before = { ...replies };
    replies['/superadmin/odsign/data/dashboard'] = new ApiError(503, 'ODSIGN_DOWN', 'ODSign fora do ar');
    replies['/superadmin/system/resources'] = new ApiError(500, 'INTERNAL', 'Falhou');
    await act(() => client.refetchQueries());
    expect(await screen.findByText('2 pontos pedem atenção')).toBeTruthy();
    const attention = await region('Precisa de atenção');
    for (const text of ['ODSign sem resposta', 'ODSign fora do ar', 'Tarefas com falha'])
      expect(attention.getByText(text)).toBeTruthy();
    expect(await screen.findByText(/Não foi possível atualizar o uso do servidor/)).toBeTruthy();

    Object.assign(replies, before);
    await act(() => client.refetchQueries());
    expect(await screen.findByText('1 ponto pede atenção')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/Não foi possível atualizar/)).toBeNull());
  });

  it('com a ligação sem resposta, o ODSign entra na conta com o motivo', async () => {
    open({ connection: 'error' });
    expect(await screen.findByText('1 ponto pede atenção')).toBeTruthy();
    const attention = await region('Precisa de atenção');
    expect(attention.getByText('ODSign sem resposta')).toBeTruthy();
    expect(attention.getByText('O ODSign não respondeu.')).toBeTruthy();
    expect(screen.getByText('Mostrando só o Orvya')).toBeTruthy();
  });

  it('enquanto o ODSign não responde, mostra o que já sabe, sem dizer que está tudo certo', async () => {
    open({ connection: 'waiting', system: { version: { ...SYSTEM.version, debug: true } } });
    expect(await screen.findByText('Depuração ligada')).toBeTruthy();
    expect(screen.queryByText(/Tudo funcionando|pede atenção/)).toBeNull();
  });

  it('sem o ODSign ligado, mostra só o Orvya e diz por quê', async () => {
    open({ connection: 'off' });
    expect(await screen.findByText('Mostrando só o Orvya')).toBeTruthy();
    expect(await screen.findByText('Tudo funcionando')).toBeTruthy();
    expect(screen.queryByText('ODSign sem resposta')).toBeNull();
  });

  it('quem só consulta vê tudo sem as correções', async () => {
    auth.role = 'SUPPORT';
    open({ ods: { ...ODS, failedJobs: { total: 2, items: [] } } });
    expect(await screen.findByText('1 ponto pede atenção')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Reprocessar|Correções/ })).toBeNull();
  });
});
