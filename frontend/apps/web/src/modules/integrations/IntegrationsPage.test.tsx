import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, Link, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider, LinkProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import IntegrationsPage from './IntegrationsPage';

const access = vi.hoisted(() => ({
  financial: false,
  odsign: false,
  admin: true,
  whatsapp: false,
}));

vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  usePerms: () => ({
    can: (perm: string) =>
      perm === 'financial.access' ? access.financial : perm === 'admin.access' ? access.admin : true,
    feature: () => true,
    planFeature: () => true,
    readOnly: false,
  }),
  useMe: () => ({
    user: { id: 'u1', name: 'Pessoa', platformRole: 'NONE' },
    tenant: { id: 't1', name: 'Escritório' },
    membership: { profile: 'COLLABORATOR', isAdmin: access.admin },
    features: { odsign: access.odsign, whatsapp: access.whatsapp },
  }),
}));

const account = {
  id: 'a1',
  name: 'Conta principal',
  isActive: true,
  chargeEnabled: false,
  chargeStatus: null,
  chargeProvider: null,
};

function renderPage(path = '/app/integrations', accounts: unknown[] = []) {
  const get = vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/financial/accounts') return accounts as never;
    if (url === '/financial/accounts/a1/charge-provider')
      return { accountId: 'a1', accountName: 'Conta principal', provider: null, enabled: false } as never;
    if (url === '/odsign/connection') return { connected: true, status: 'ACTIVE', canManage: false } as never;
    if (url === '/whatsapp/connections') return { limit: 1, used: 0, signup: null, items: [] } as never;
    if (url === '/me/preferences') return { timezone: 'America/Sao_Paulo' } as never;
    if (url === '/me/ical-url')
      return {
        url: 'https://app.orvya.test/ical/abc',
        webcalUrl: 'webcal://app.orvya.test/ical/abc',
      } as never;
    return [] as never;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(
    [
      { path: '/app/integrations', element: <IntegrationsPage /> },
      { path: '/app/integrations/:item', element: <IntegrationsPage /> },
    ],
    { initialEntries: [path] },
  );
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        {/* Como no app: sem ele, o voltar vira um link comum, que recarrega a página. */}
        <LinkProvider component={Link}>
          <RouterProvider router={router} />
        </LinkProvider>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return get;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  access.financial = false;
  access.odsign = false;
  access.admin = true;
  access.whatsapp = false;
});

const CALENDARS = ['Google Agenda', 'Apple Calendar', 'Outlook'];
const cards = async () => {
  const list = await screen.findByRole('list', { name: 'Integrações' });
  return within(list).getAllByRole('link');
};

describe('integrações do escritório', () => {
  it('mostra um card por integração, e o card abre as configurações dela', async () => {
    access.financial = true;
    access.odsign = true;
    access.whatsapp = true;
    renderPage('/app/integrations', [account]);
    const links = await cards();
    expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['WhatsApp', '/app/integrations/whatsapp'],
      ['ODSign', '/app/integrations/odsign'],
      ['Asaas', '/app/integrations/asaas'],
      ['Efí Bank', '/app/integrations/efi'],
      ['Google Agenda', '/app/integrations/google-agenda'],
      ['Apple Calendar', '/app/integrations/apple-calendar'],
      ['Outlook', '/app/integrations/outlook'],
    ]);
    expect(await screen.findByText('Conectada')).toBeTruthy();
    fireEvent.click(links[4]);
    expect(await screen.findByRole('heading', { name: 'Google Agenda' })).toBeTruthy();
    expect(await screen.findByDisplayValue('https://app.orvya.test/ical/abc')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Adicionar ao Outlook' })).toBeNull();
    fireEvent.click(screen.getByRole('link', { name: 'Voltar para Integrações' }));
    expect(await cards()).toHaveLength(7);
  });

  it('no menu das configurações, Integrações é um link, sem subitens', async () => {
    access.odsign = true;
    renderPage('/app/integrations/outlook');
    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    const link = within(nav).getByRole('link', { name: 'Integrações' });
    expect(link.getAttribute('href')).toBe('/app/integrations');
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(within(nav).queryByRole('button', { name: 'Integrações' })).toBeNull();
  });

  it('a pesquisa de configurações leva direto à integração', async () => {
    access.financial = true;
    renderPage('/app/integrations', [account]);
    fireEvent.change(await screen.findByRole('searchbox', { name: 'Pesquisar configurações' }), {
      target: { value: 'cobrancas' },
    });
    const found = screen.getByRole('list', { name: 'Configurações encontradas' });
    expect(
      within(found)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/app/integrations/asaas', '/app/integrations/efi']);
  });

  it('sem acesso ao financeiro, não pede as contas (evita o 403) e esconde Asaas e Efí Bank', async () => {
    access.admin = false;
    const get = renderPage();
    expect((await cards()).map((link) => link.textContent)).toEqual(CALENDARS);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(get.mock.calls.map(([path]) => path)).not.toContain('/financial/accounts');
  });

  it('a situação fica só no card do provedor em que a conta está credenciada', async () => {
    access.financial = true;
    renderPage('/app/integrations', [{ ...account, chargeEnabled: true, chargeProvider: 'EFI' }]);
    const status = await screen.findByText('Conta credenciada');
    const card = status.closest('article')!;
    expect(within(card).getByRole('link').textContent).toBe('Efí Bank');
    // Conectada, a borda e o conector verdes ficam no lugar do selo; o texto é só para os leitores de tela.
    expect(status.className).toBe('sr-only');
    expect(card.className).toContain('border-whatsapp');
    expect(card.querySelector('[data-symbol="plug"]')).toBeTruthy();
    const other = screen.getByRole('link', { name: 'Asaas' }).closest('article')!;
    expect(other.className).not.toContain('border-whatsapp');
    expect(other.querySelector('[data-symbol="plug-slash"]')).toBeTruthy();
  });

  it('Asaas e Efí Bank abrem o credenciamento da conta já no provedor, sem perguntar qual', async () => {
    access.financial = true;
    const get = renderPage('/app/integrations/efi', [account]);
    expect(await screen.findByText('Conta principal')).toBeTruthy();
    await waitFor(() =>
      expect(get.mock.calls.map(([path]) => path)).toContain('/financial/accounts/a1/charge-provider'),
    );
    expect(await screen.findByText('1. Conta Efí Bank')).toBeTruthy();
    expect(screen.queryByText('Provedor')).toBeNull();
  });

  it('conta já credenciada no outro provedor não é oferecida', async () => {
    access.financial = true;
    const get = renderPage('/app/integrations/efi', [
      { ...account, chargeEnabled: true, chargeProvider: 'ASAAS' },
    ]);
    expect(await screen.findByText('Nenhuma conta financeira livre')).toBeTruthy();
    expect(get.mock.calls.map(([path]) => path)).not.toContain('/financial/accounts/a1/charge-provider');
  });

  it.each(['cobrancas', 'agenda'])('o endereço antigo %s volta para os cards', async (old) => {
    renderPage(`/app/integrations/${old}`);
    expect((await cards()).map((link) => link.textContent)).toEqual(CALENDARS);
  });

  it('em tela estreita, as seções das configurações ficam em abas', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (media) =>
        ({
          matches: false,
          media,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList,
    );
    renderPage('/app/integrations/outlook');
    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    expect(nav.querySelector('.orvya-tab')).toBeTruthy();
    expect(nav.querySelector('.sidebar-nav-item')).toBeNull();
  });

  it('WhatsApp só aparece com o módulo liberado e para administradores', async () => {
    access.whatsapp = true;
    renderPage('/app/integrations/whatsapp');
    expect(await screen.findByRole('heading', { name: 'Escolha como conectar' })).toBeTruthy();
    // O nome da integração aparece uma vez só, no título da página.
    expect(screen.getAllByRole('heading', { name: 'WhatsApp' })).toHaveLength(1);
    cleanup();
    access.admin = false;
    renderPage('/app/integrations/whatsapp');
    expect((await cards()).map((link) => link.textContent)).toEqual(CALENDARS);
    expect(screen.queryByRole('heading', { name: 'Escolha como conectar' })).toBeNull();
  });
});
