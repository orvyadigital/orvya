import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { NavigationCoordinator } from '@/app/NavigationCoordinator';
import { api, ApiError } from '@/lib/api';
import fixtures from '@/test/fixtures/superadmin.json';
import SettingsPage from './SettingsPage';

const me = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/lib/auth', () => ({ useMe: () => me.current }));
me.current = fixtures.me;
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
  me.current = fixtures.me;
});

function renderPage(entry = '/superadmin/settings', settings: Record<string, unknown> = fixtures.settings) {
  vi.spyOn(api, 'get').mockImplementation(async (path) => {
    if (path === '/superadmin/settings') return settings as never;
    if (path === '/superadmin/options/plans') return fixtures.plans as never;
    if (path === '/superadmin/notices') return [] as never;
    throw new Error(`GET inesperado: ${path}`);
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  const router = createMemoryRouter(
    [
      {
        element: <NavigationCoordinator />,
        children: [
          {
            path: '/superadmin/settings',
            element: (
              <>
                <SettingsPage />
                <Link to="/other">Outra página</Link>
              </>
            ),
          },
          { path: '/superadmin/billing', element: <p>Cobranças aberta</p> },
          { path: '/other', element: <p>Outra página aberta</p> },
        ],
      },
    ],
    { initialEntries: [entry] },
  );
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <RouterProvider router={router} />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return router;
}

/** As seções ficam nas abas do design system (`Tabs` de @orvya/ui): a aba aberta é a selecionada. */
const tabs = () => within(screen.getByRole('tablist', { name: 'Seções de configuração' }));
const selected = (name: string) => tabs().getByRole('tab', { name }).getAttribute('aria-selected');
const EMAIL = 'E-mail de contato';

describe('configurações do Super Admin', () => {
  it('organiza as seções em abas, sem Servidor e sem as regras de cobrança', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Cadastro de escritórios' });
    expect(
      tabs()
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Cadastro', 'Comunicação', 'Segurança', 'Manutenção']);
    expect(selected('Cadastro')).toBe('true');
    // Cadastro, teste grátis e a busca pela OAB do site ficam juntos na aba Cadastro, cada um num bloco do menu lateral.
    const blocks = within(screen.getByRole('navigation', { name: 'Blocos de Cadastro' }));
    expect(blocks.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Cadastro de escritórios',
      'Busca pela OAB no site',
    ]);
    expect(screen.queryByRole('heading', { name: 'Busca pela OAB no site' })).toBeNull();
    fireEvent.click(blocks.getByRole('button', { name: 'Busca pela OAB no site' }));
    expect(screen.getByRole('heading', { name: 'Busca pela OAB no site' })).toBeTruthy();
    // Multa, juros e vencimentos ficam em Cobranças › Regras, a um clique do subtítulo.
    expect(screen.queryByRole('textbox', { name: 'Dias até o 1º vencimento' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Multa por atraso (%)' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Cobranças › Regras' }).getAttribute('href')).toBe(
      '/superadmin/billing?tab=rules',
    );
  });

  it('preserva alterações ao trocar de aba e ainda confirma a saída da página', async () => {
    const router = renderPage('/superadmin/settings?tab=communication&secao=contact');
    fireEvent.change(await screen.findByRole('textbox', { name: EMAIL }), {
      target: { value: 'rascunho@example.test' },
    });
    fireEvent.click(tabs().getByRole('tab', { name: 'Segurança' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(router.state.location.search).toBe('?tab=security');
    expect(selected('Segurança')).toBe('true');
    expect(screen.queryByRole('textbox', { name: EMAIL })).toBeNull();
    fireEvent.click(tabs().getByRole('tab', { name: 'Comunicação' }));
    fireEvent.click(screen.getByRole('button', { name: 'Contato da plataforma' }));
    expect(screen.getByRole('textbox', { name: EMAIL })).toHaveProperty('value', 'rascunho@example.test');
    fireEvent.click(screen.getByRole('link', { name: 'Outra página' }));
    await screen.findByRole('dialog', { name: 'Descartar alterações?' });
    expect(screen.queryByText('Outra página aberta')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continuar editando' }));
    expect(router.state.location.pathname).toBe('/superadmin/settings');
  });

  it('a releitura que falha mantém o que está sendo digitado, com um aviso', async () => {
    renderPage('/superadmin/settings?tab=communication&secao=contact');
    const email = () => screen.getByRole('textbox', { name: EMAIL });
    await waitFor(email);
    fireEvent.change(email(), { target: { value: 'rascunho@example.test' } });
    vi.mocked(api.get).mockRejectedValue(new Error('sem rede'));
    await clients[0].refetchQueries();
    await screen.findByText(/^Não foi possível atualizar as configurações/);
    expect(email()).toHaveProperty('value', 'rascunho@example.test');
  });

  it('mantém os links antigos das seções e abre sua aba correspondente', async () => {
    renderPage('/superadmin/settings#setting-retention');
    await screen.findByRole('textbox', { name: 'Histórico de alterações' });
    expect(selected('Segurança')).toBe('true');
    for (const [old, tab] of [
      ['identity', 'Comunicação'],
      ['general', 'Cadastro'],
      ['signup', 'Cadastro'],
      ['server', 'Cadastro'],
    ]) {
      cleanup();
      renderPage(`/superadmin/settings?tab=${old}`);
      // A aba aparece quando as seções chegam da API.
      await screen.findByRole('tab', { name: tab });
      expect(selected(tab), old).toBe('true');
    }
  });

  it('reúne na aba Comunicação, num menu lateral por bloco, os avisos, o contato e a Central de ajuda, sem as notícias públicas', async () => {
    const router = renderPage('/superadmin/settings?tab=support');
    const region = await screen.findByRole('region', { name: 'Comunicação' });
    const nav = within(region).getByRole('navigation', { name: 'Blocos de Comunicação' });
    expect(
      within(nav)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Avisos', 'Novidades', 'Contato da plataforma', 'Vídeos da Central de ajuda']);
    // Avisos abre primeiro; os outros blocos ficam montados, mas escondidos.
    expect(await within(region).findByRole('button', { name: 'Adicionar aviso' })).toBeTruthy();
    expect(within(region).queryByRole('button', { name: 'Adicionar notícia' })).toBeNull();
    expect(await within(region).findByText('Nenhum aviso cadastrado')).toBeTruthy();
    expect(within(region).queryByRole('heading', { name: 'Contato da plataforma' })).toBeNull();
    // Novidades: os cards do fim do menu do app, na mesma tabela dos avisos (`placement=CARD`).
    fireEvent.click(within(nav).getByRole('button', { name: 'Novidades' }));
    expect(await within(region).findByText('Nenhuma novidade cadastrada')).toBeTruthy();
    expect(within(region).getByRole('button', { name: 'Adicionar novidade' })).toBeTruthy();
    expect(api.get).toHaveBeenCalledWith('/superadmin/notices', { placement: 'CARD' }, expect.anything());
    fireEvent.click(within(nav).getByRole('button', { name: 'Contato da plataforma' }));
    expect(within(region).getByRole('heading', { name: 'Contato da plataforma' })).toBeTruthy();
    expect(within(region).queryByRole('button', { name: 'Adicionar aviso' })).toBeNull();
    expect(router.state.location.search).toContain('secao=contact');
    fireEvent.click(within(nav).getByRole('button', { name: 'Vídeos da Central de ajuda' }));
    expect(within(region).getByRole('heading', { name: 'Vídeos da Central de ajuda' })).toBeTruthy();
    expect(
      within(nav).getByRole('button', { name: 'Vídeos da Central de ajuda' }).getAttribute('aria-current'),
    ).toBe('page');
    expect(selected('Comunicação')).toBe('true');
  });

  it('leva o endereço antigo das regras de cobrança para Cobranças › Regras', async () => {
    const router = renderPage('/superadmin/settings?tab=billing');
    await screen.findByText('Cobranças aberta');
    expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(
      '/superadmin/billing?tab=rules',
    );
  });

  it('o endereço recusado numa lista aparece no campo dela até a pessoa corrigir', async () => {
    const message = '“203.0.113.999” não é um endereço nem uma faixa de IP.';
    vi.spyOn(api, 'put').mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', 'Revise os campos indicados', {
        fieldErrors: [{ path: 'value.superadminIpAllowlist.1', message }],
      }),
    );
    renderPage('/superadmin/settings?tab=security&secao=panel-access');
    const field = await screen.findByRole('textbox', { name: 'Endereços IP autorizados' });
    fireEvent.change(field, { target: { value: '203.0.113.10\n203.0.113.999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(field, { target: { value: '203.0.113.10' } });
    await waitFor(() => expect(screen.queryByText(message)).toBeNull());
  });

  it('salvar manda só o campo alterado, sem desfazer o que outra pessoa mudou', async () => {
    const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
    renderPage('/superadmin/settings?tab=security&secao=login');
    const field = await screen.findByRole('textbox', { name: 'Tentativas permitidas por endereço' });
    fireEvent.change(field, { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith('/superadmin/settings/security', { value: { loginIpMax: 20 } }),
    );
  });

  it('depois de salvar, voltar o campo ao valor de antes também é uma alteração', async () => {
    const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
    // A consulta da página continua com o valor antigo: é como se a releitura ainda não tivesse chegado.
    renderPage('/superadmin/settings?tab=security&secao=login');
    const field = await screen.findByDisplayValue('10');
    fireEvent.change(field, { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await screen.findByText('Configuração salva.');
    fireEvent.change(field, { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(put).toHaveBeenLastCalledWith('/superadmin/settings/security', { value: { loginIpMax: 10 } }),
    );
  });

  it('mostra só as seções liberadas pela API e avisa quando não há nenhuma', async () => {
    me.current = {
      ...fixtures.me,
      user: { ...fixtures.me.user, platformAreas: ['BILLING'], isPrimarySuperAdmin: false },
    };
    renderPage('/superadmin/settings', { 'billing.general': fixtures.settings['billing.general'] });
    expect(await screen.findByText('Seu acesso não inclui configurações')).toBeTruthy();
    expect(screen.queryByRole('tablist', { name: 'Seções de configuração' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Adicionar aviso' })).toBeNull();
  });
});
