import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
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
        <RouterProvider router={router} />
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

/**
 * Sem acesso às configurações (sem o menu lateral delas), o próprio título da seção abre o menu das integrações (desde
 * 17/12/2026 o menu secundário é suspenso, no lugar da coluna de navegação).
 */
async function openMenu(current: string) {
  const name = `Integrações: ${current}`;
  fireEvent.keyDown(await screen.findByRole('button', { name }), { key: 'Enter' });
  // O menu leva o nome do botão que o abre (aria-labelledby do Radix).
  return screen.findByRole('menu', { name });
}

describe('integrações do escritório', () => {
  it('sem acesso ao financeiro, não pede as contas (evita o 403), esconde Cobranças e abre a agenda', async () => {
    access.admin = false;
    const get = renderPage();
    expect(await screen.findByText('Eventos, audiências e prazos. As tarefas não entram.')).toBeTruthy();
    const nav = await openMenu('Agenda');
    expect(within(nav).queryByRole('menuitem', { name: /Cobranças/ })).toBeNull();
    expect(within(nav).getByRole('menuitem', { name: 'Agenda' }).getAttribute('aria-current')).toBe('page');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(get.mock.calls.map(([path]) => path)).not.toContain('/financial/accounts');
  });

  it('com acesso ao financeiro, Cobranças abre direto o credenciamento da conta, sem passar por um card', async () => {
    access.financial = true;
    const get = renderPage('/app/integrations', [account]);
    expect(await screen.findByText('Boletos e Pix dos clientes, pelo Asaas ou pelo Efí Bank.')).toBeTruthy();
    expect((await screen.findAllByText('Conta principal')).length).toBeGreaterThan(0);
    await waitFor(() =>
      expect(get.mock.calls.map(([path]) => path)).toContain('/financial/accounts/a1/charge-provider'),
    );
  });

  it('em Configurações, o menu lateral abre as integrações ao lado do item, sem o menu no título', async () => {
    access.odsign = true;
    renderPage('/app/integrations');
    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    expect(within(nav).getByRole('link', { name: 'Escritório' }).getAttribute('href')).toBe('/app/config/office');
    const integrations = () => within(nav).getByRole('button', { name: 'Integrações' });
    expect(integrations().getAttribute('aria-current')).toBe('true');
    // O clique não abre nem navega; o teclado abre a lista.
    fireEvent.click(integrations());
    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.keyDown(integrations(), { key: 'Enter' });
    // Sem integração no endereço, a primeira está aberta.
    expect((await screen.findByRole('menuitem', { name: 'ODSign' })).getAttribute('aria-current')).toBe('page');
    expect(screen.queryByRole('button', { name: /^Integrações:/ })).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Agenda' }));
    expect(await screen.findByText('Eventos, audiências e prazos. As tarefas não entram.')).toBeTruthy();
    fireEvent.keyDown(integrations(), { key: 'Enter' });
    expect((await screen.findByRole('menuitem', { name: 'Agenda' })).getAttribute('aria-current')).toBe('page');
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
    renderPage('/app/integrations/agenda');
    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    expect(nav.querySelector('.orvya-tab')).toBeTruthy();
    expect(nav.querySelector('.sidebar-nav-item')).toBeNull();
  });

  it('WhatsApp só aparece com o módulo liberado e para administradores', async () => {
    access.whatsapp = true;
    renderPage('/app/integrations/whatsapp');
    expect(await screen.findByRole('heading', { name: 'Escolha como conectar' })).toBeTruthy();
    // O nome da integração aparece uma vez só, no título da seção.
    expect(screen.getAllByRole('heading', { name: 'WhatsApp' })).toHaveLength(1);
    cleanup();
    access.admin = false;
    renderPage('/app/integrations/whatsapp');
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Escolha como conectar' })).toBeNull());
  });

  it('lista as integrações sem títulos de grupo e o endereço de cada item abre as configurações dele', async () => {
    access.financial = true;
    access.odsign = true;
    access.admin = false;
    renderPage('/app/integrations/odsign');
    expect(await screen.findByText('Assinatura eletrônica dos documentos do escritório.')).toBeTruthy();
    expect(await screen.findByText('Só administradores do escritório configuram a integração')).toBeTruthy();
    const nav = await openMenu('ODSign');
    expect(within(nav).queryByText('Do escritório')).toBeNull();
    expect(within(nav).queryByText('Pessoais')).toBeNull();
    const items = within(nav).getAllByRole('menuitem');
    expect(items.map((link) => link.textContent)).toEqual(['ODSign', 'Cobranças', 'Agenda']);
    expect(items.map((link) => link.getAttribute('href'))).toEqual([
      '/app/integrations/odsign',
      '/app/integrations/cobrancas',
      '/app/integrations/agenda',
    ]);
    // A situação da conexão fica ao lado do nome, para leitores de tela também.
    expect(
      (await within(nav).findByRole('menuitem', { name: 'ODSign Conectada' })).getAttribute('aria-current'),
    ).toBe('page');
  });
});
