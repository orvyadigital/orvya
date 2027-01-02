import type React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import SourcePage from './SourcePage';
import OverviewPage from './OverviewPage';
import BoardPage from './BoardPage';
import CaptchaPage from './CaptchaPage';
import CoveragePage from './CoveragePage';
import CredentialsPage from './CredentialsPage';

const role = vi.hoisted(() => ({ value: 'SUPER_ADMIN' }));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: { id: 'admin', platformRole: role.value, platformAreas: ['PLATFORM'], isPrimarySuperAdmin: false },
    memberships: [],
  }),
}));
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.forEach((c) => c.clear());
  clients.length = 0;
  vi.restoreAllMocks();
  vi.useRealTimers();
  role.value = 'SUPER_ADMIN';
});
// As telas ficam em Integrações › Consultas judiciais; a API continua em /superadmin/api-buscas.
function open(component: React.JSX.Element, path = '/superadmin/integrations/courts/jusbr') {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(q);
  render(
    <QueryClientProvider client={q}>
      <MemoryRouter initialEntries={[path]}>
        <FeedbackProvider>
          <Routes>
            <Route path="/superadmin/integrations/courts/*" element={component} />
          </Routes>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const source = {
  enabled: false,
  configured: true,
  identity: null,
  config: {},
  lastTest: null,
  lastUsedAt: null,
  usage: null,
  info: null,
  runs: [],
  secrets: {},
};
it('mostra a rotina ligada conforme gravado e envia a marcação alterada', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({ ...source, enabled: true });
  const put = vi.spyOn(api, 'put').mockResolvedValue({ ...source, enabled: false });
  open(<SourcePage />, '/superadmin/integrations/courts/lista-diaria');
  const checkbox = await screen.findByRole('checkbox', { name: 'Rotina ligada' });
  expect(checkbox.getAttribute('aria-checked')).toBe('true');
  fireEvent.click(checkbox);
  expect(checkbox.getAttribute('aria-checked')).toBe('false');
  fireEvent.click(screen.getByRole('button', { name: 'Salvar configurações' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      '/superadmin/api-buscas/sources/CNJ_DAILY_LIST',
      expect.objectContaining({ enabled: false }),
    ),
  );
  fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole('button', { name: 'Salvar configurações' }));
  await waitFor(() =>
    expect(put).toHaveBeenLastCalledWith(
      '/superadmin/api-buscas/sources/CNJ_DAILY_LIST',
      expect.objectContaining({ enabled: true }),
    ),
  );
});
it('os endereços adicionais vão com o que está na tela, mesmo sem sair do campo', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({ ...source, config: { extraHosts: ['dados.cnj.jus.br'] } });
  const put = vi.spyOn(api, 'put').mockResolvedValue(source);
  open(<SourcePage />, '/superadmin/integrations/courts/lista-diaria');
  const hosts = await screen.findByLabelText('Endereços adicionais dos arquivos');
  expect(hosts).toHaveProperty('value', 'dados.cnj.jus.br');
  for (const value of ['dados.cnj.jus.br,', 'dados.cnj.jus.br, arquivos.cnj.jus.br']) {
    fireEvent.change(hosts, { target: { value } });
    expect(hosts).toHaveProperty('value', value);
  }
  fireEvent.submit(hosts.closest('form')!);
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      '/superadmin/api-buscas/sources/CNJ_DAILY_LIST',
      expect.objectContaining({ extraHosts: ['dados.cnj.jus.br', 'arquivos.cnj.jus.br'] }),
    ),
  );
});
it('limite diário em branco pede um número; zero é digitado', async () => {
  vi.spyOn(api, 'get').mockResolvedValue(source);
  const put = vi.spyOn(api, 'put').mockResolvedValue(source);
  open(<SourcePage />, '/superadmin/integrations/courts/jusbr');
  const quota = await screen.findByLabelText('Consultas por escritório por dia');
  fireEvent.change(quota, { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar configurações' }));
  expect(await screen.findByText('Informe um número.')).toBeTruthy();
  expect(put).not.toHaveBeenCalled();
  fireEvent.change(quota, { target: { value: '0' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar configurações' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      '/superadmin/api-buscas/sources/JUSBR',
      expect.objectContaining({ dailyQuotaOffice: 0, dailyQuotaGlobal: 1000 }),
    ),
  );
});
it('a releitura que falha mantém a página e o que está sendo digitado, com um aviso', async () => {
  const get = vi.spyOn(api, 'get').mockResolvedValue(source);
  open(<SourcePage />, '/superadmin/integrations/courts/jusbr');
  const quota = () => screen.getByLabelText('Consultas por escritório por dia');
  await waitFor(quota);
  fireEvent.change(quota(), { target: { value: '350' } });
  get.mockRejectedValue(new Error('sem rede'));
  await clients[0].refetchQueries();
  await screen.findByText(/^Não foi possível atualizar esta página/);
  expect(quota()).toHaveProperty('value', '350');
  get.mockResolvedValue(source);
  fireEvent.click(screen.getByRole('button', { name: 'Tentar novamente' }));
  await waitFor(() => expect(screen.queryByText(/^Não foi possível atualizar/)).toBeNull());
  expect(quota()).toHaveProperty('value', '350');
});
it('o percentual do orçamento aparece como foi digitado e pode ficar em branco', async () => {
  const captcha = {
    status: 'WORKING',
    message: 'Resolução de CAPTCHA funcionando normalmente.',
    enabled: true,
    configured: true,
    maskedKey: '••••1234',
    balance: 10,
    balanceError: null,
    lastTest: null,
    lastUsedAt: null,
    budget: {
      dailyBudgetUsd: 1,
      monthlyBudgetUsd: 20,
      enrichmentShare: 0.2,
      lowBalanceUsd: 2,
      spentTodayUsd: 0,
      spentMonthUsd: 0,
    },
    stats: { solved: 0, failed: 0, rejected: 0, costUsd: 0 },
  };
  vi.spyOn(api, 'get').mockImplementation(
    async (path) => (path.endsWith('/solves') ? { items: [], total: 0 } : captcha) as never,
  );
  const put = vi.spyOn(api, 'put').mockResolvedValue(captcha);
  open(<CaptchaPage />, '/superadmin/integrations/courts/2captcha');
  const share = await screen.findByLabelText('Orçamento para enriquecimento (%)');
  expect(share).toHaveProperty('value', '20');
  for (const value of ['55', '', '29']) {
    fireEvent.change(share, { target: { value } });
    expect(share).toHaveProperty('value', value);
  }
  fireEvent.click(screen.getByRole('button', { name: 'Salvar configurações' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      '/superadmin/api-buscas/captcha',
      expect.objectContaining({ enrichmentShare: 0.29 }),
    ),
  );
});
it('confirma a remoção, com o que mais sai, e chama o endpoint da credencial correta', async () => {
  const config = { account2: { authMethod: 'PASSWORD' }, weeklyOabRerun: 'ON' };
  vi.spyOn(api, 'get').mockResolvedValue({ ...source, config });
  const del = vi.spyOn(api, 'del').mockResolvedValue(undefined);
  open(<SourcePage />, '/superadmin/integrations/courts/jusbr');
  fireEvent.click(await screen.findByRole('button', { name: 'Remover credenciais' }));
  const dialog = screen.getByRole('dialog');
  expect(
    within(dialog).getByText(/A conexão 2 também é removida\. A releitura semanal pela OAB é desligada\.$/),
  ).toBeTruthy();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remover' }));
  await waitFor(() => expect(del).toHaveBeenCalledWith('/superadmin/api-buscas/sources/JUSBR'));
});
it('o teste de conexão informa o andamento e o desfecho no mesmo aviso, sem banner de resultado', async () => {
  vi.spyOn(api, 'get').mockResolvedValue(source);
  let finish: (value: unknown) => void = () => {};
  const post = vi.spyOn(api, 'post').mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }) as never,
  );
  open(<SourcePage />, '/superadmin/integrations/courts/jusbr');
  fireEvent.click(await screen.findByRole('button', { name: 'Testar conexão' }));
  await screen.findByText('Testando conexão…');
  expect(post).toHaveBeenCalledWith('/superadmin/api-buscas/sources/JUSBR/test', {});
  finish({
    ok: false,
    message: 'Login recusado pelo JUS.BR.',
    steps: [{ label: 'Autenticação', ok: false, message: 'recusada' }],
  });
  await waitFor(() =>
    expect(document.querySelector('[data-sonner-toast][data-type="error"]')?.textContent).toContain(
      'Login recusado pelo JUS.BR.',
    ),
  );
  expect(document.querySelector('[data-sonner-toast][data-type="loading"]')).toBeNull();
  expect(screen.queryByText('Teste com falha')).toBeNull();
  expect(
    within(screen.getByRole('list', { name: 'Etapas do teste' })).getByText(/Autenticação: recusada/),
  ).toBeTruthy();
});
it('suporte consulta a configuração sem botões de alteração ou teste', async () => {
  role.value = 'SUPPORT';
  vi.spyOn(api, 'get').mockResolvedValue(source);
  open(<SourcePage />, '/superadmin/integrations/courts/lista-diaria');
  await screen.findByRole('checkbox', { name: 'Rotina ligada' });
  expect(screen.queryByRole('button', { name: 'Salvar configurações' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Testar conexão' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Remover credenciais' })).toBeNull();
});
it('filtra tribunais sem confundir conector desativado com conexão funcionando', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    summary: { working: 0, problem: 0, disabled: 2, unverified: 0 },
    captcha: { status: 'UNVERIFIED', message: 'Não configurado' },
    courts: [
      {
        court: 'TJSP',
        slug: 'tjsp',
        label: 'TJSP',
        acronym: 'TJSP',
        systemLabel: 'e-SAJ',
        status: 'DISABLED',
        message: 'Desativado',
        total: 0,
        success: 0,
        notFound: 0,
        errors: 0,
        officesServed: 0,
        costUsd: null,
        lastQueryAt: null,
      },
      {
        court: 'TJRJ',
        slug: 'tjrj',
        label: 'TJRJ',
        acronym: 'TJRJ',
        systemLabel: 'PJe',
        status: 'DISABLED',
        message: 'Desativado',
        total: 0,
        success: 0,
        notFound: 0,
        errors: 0,
        officesServed: 0,
        costUsd: null,
        lastQueryAt: null,
      },
    ],
  });
  open(<OverviewPage />, '/superadmin/integrations/courts');
  await screen.findByRole('link', { name: 'TJSP' });
  expect(api.get).toHaveBeenCalledWith('/superadmin/api-buscas', { period: '7d' }, expect.anything());
  expect(screen.getByRole('link', { name: 'TJRJ' }).getAttribute('href')).toBe(
    '/superadmin/integrations/courts/tribunais/tjrj',
  );
  fireEvent.change(screen.getByLabelText('Buscar tribunal'), { target: { value: 'TJRJ' } });
  expect(screen.queryByRole('link', { name: 'TJSP' })).toBeNull();
  expect(screen.getByRole('link', { name: 'TJRJ' })).toBeTruthy();
});
it('a visão geral abre nos últimos 7 dias, e "Todo o período" se atualiza com menos frequência', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const get = vi.spyOn(api, 'get').mockResolvedValue({
    at: '2027-01-02T12:00:00.000Z',
    summary: { operational: 1, slow: 0, down: 0, off: 0, unknown: 0, total: 3, errors: 0 },
    groups: [{ key: 'STATE', label: 'Justiça Estadual' }],
    items: [
      {
        key: 'TJSP',
        name: 'TJSP',
        group: 'STATE',
        state: 'OPERATIONAL',
        message: 'Funcionando.',
        total: 3,
        errors: 0,
        path: 'tribunais/tjsp',
      },
    ],
  });
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  open(<BoardPage />, '/superadmin/integrations/courts');
  await screen.findByRole('link', { name: 'TJSP' });
  expect(get).toHaveBeenCalledWith('/superadmin/api-buscas/board', { period: '7d' }, expect.anything());
  await pass(31_000);
  expect(get).toHaveBeenCalledTimes(2);
  cleanup();
  get.mockClear();
  open(<BoardPage />, '/superadmin/integrations/courts?period=all');
  await screen.findByRole('link', { name: 'TJSP' });
  await pass(31_000);
  expect(get).toHaveBeenCalledTimes(1);
  await pass(300_000);
  expect(get).toHaveBeenCalledTimes(2);
});
it('a cobertura mostra os nomes dos indicadores e dos tribunais, e não os códigos gravados', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    indicators: { completeness: null },
    warnings: [],
    courts: [
      {
        court: 'TJPR_PROJUDI',
        label: 'TJPR — Projudi',
        system: 'Projudi',
        enabled: true,
        reader: 'número CNJ, 1º grau',
        capabilities: null,
        captcha: 'IMAGE',
        captchaAuto: false,
        captchaApproved: false,
        validated: false,
        probe: { day: '2026-12-29', ok: true, fields: 5 },
      },
    ],
    monthly: [{ court: 'TJPR_PROJUDI', events: 10, http: 25, captcha: 0, successRatio: 0.9 }],
    series: [{ day: '2027-01-01', metric: 'completeness_index', value: 0.93, sample: 40 }],
  });
  open(<CoveragePage />, '/superadmin/integrations/courts/cobertura');
  const monthly = await screen.findByRole('table', { name: 'Custo e resultado por tribunal' });
  expect(within(monthly).getByText('TJPR — Projudi')).toBeTruthy();
  const series = screen.getByRole('table', { name: 'Medições dos últimos 30 dias' });
  expect(within(series).getByText('Completude')).toBeTruthy();
  expect(screen.getByText('29/12/2026 · Funcionou')).toBeTruthy();
  expect(screen.getByText('Imagem · Desligado')).toBeTruthy();
});
it('exibe a identidade mascarada e a validade por extenso na lista consolidada', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    items: [
      {
        key: 'TWOCAPTCHA',
        label: '2Captcha',
        kind: 'Chave de API',
        status: 'UNVERIFIED',
        identity: '••••1234',
        secondFactor: null,
        expiresAt: '2027-05-10T14:32:00.000Z',
        usedBy: ['CAPTCHA dos tribunais'],
        lastTest: null,
        lastUsedAt: null,
        changedAt: null,
        editHref: '/superadmin/api-buscas/2captcha',
      },
    ],
  });
  open(<CredentialsPage />, '/superadmin/integrations/courts/credenciais');
  await screen.findByText('••••1234');
  expect(screen.getByText(/^Válida até 10\/05\/2027/)).toBeTruthy();
  expect(api.get).toHaveBeenCalledWith('/superadmin/api-buscas/credentials', {}, expect.anything());
  expect(screen.getByText('Não verificado')).toBeTruthy();
  // O endereço vem da API (formato antigo); a rota antiga redireciona para Integrações › Consultas judiciais.
  expect(screen.getByRole('link', { name: 'Configurar' }).getAttribute('href')).toBe(
    '/superadmin/api-buscas/2captcha',
  );
});
