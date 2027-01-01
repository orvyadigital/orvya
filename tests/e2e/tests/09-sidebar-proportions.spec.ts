import { expect, test } from '@playwright/test';
import { themeColor } from './helpers';

// Sessões fictícias: estes cenários nunca consultam nem alteram a API real.
const session = (kind: 'office' | 'admin') => ({
  sessionKind: 'APP',
  user: {
    id: 'ui-user', name: 'Revisão da interface', email: 'ui@example.test', hasPhoto: false,
    platformRole: kind === 'admin' ? 'SUPER_ADMIN' : 'NONE',
    platformAreas: ['CLIENTS', 'PLATFORM', 'BILLING'], isPrimarySuperAdmin: kind === 'admin',
  },
  tenant: kind === 'office' ? {
    id: 'ui-tenant', name: 'Escritório de demonstração', status: 'ACTIVE', readOnly: false,
    subscriptionStatus: 'ACTIVE', trialEndsAt: null, trialDaysLeft: null,
  } : null,
  membership: kind === 'office' ? {
    userId: 'ui-user', profile: 'COORDINATOR', isAdmin: true,
    canAccessFinancial: true, canAccessHonoraries: true, teamIds: [],
  } : null,
  memberships: [], impersonation: null, plan: null,
  features: { workflows: true, publications: true },
  preferences: {
    timezone: 'America/Sao_Paulo', notificationPrefs: {}, widgetsConfig: {},
    icalToken: '',
  },
});

// A aba identifica a tarefa e o escritório; o H1 da página entra no título assim que ela carrega.
// O título da aba é fixo no aplicativo.
const pageTitle = (_page: string) => 'Orvya';

test('páginas abrem com foco no título, nunca em campo, e a navegação continua disponível pelo teclado', async ({ page }) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/auth/me') ? session('office') : [],
  }));
  const title = page.getByRole('heading', { level: 1 });
  await page.goto('/app/profile/identification');
  await expect(page).toHaveTitle(pageTitle('Meu perfil'));
  await expect(title).toBeFocused();
  const contacts = page.getByRole('navigation', { name: 'Menu principal', exact: true }).getByRole('link', { name: 'Contatos', exact: true });
  await contacts.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveTitle(pageTitle('Contatos'));
  await expect(title).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
  await expect(title).not.toBeFocused();
  await page.goto('/app/contacts/new');
  await expect(page).toHaveTitle(pageTitle('Adicionar contato'));
  await expect(title).toBeFocused();
});

test('perfil: foto ampliada, apelido oculto e espaçamento do cabeçalho', async ({ page }) => {
  await page.route('**/api/v1/**', (route) => route.fulfill({
    json: new URL(route.request().url()).pathname.endsWith('/auth/me')
      ? { ...session('office'), user: { ...session('office').user, nickname: 'Apelido preservado' } }
      : [],
  }));
  await page.goto('/app/profile/identification');
  // A foto fica no cartão único da Identificação, sem título próprio: o avatar é o botão de envio.
  const photo = page.getByRole('button', { name: /^(Enviar|Alterar) foto$/ });
  await expect(photo.locator('[data-slot="avatar"]')).toHaveCSS('width', '90px');
  await expect(photo.locator('[data-slot="avatar"]')).toHaveCSS('height', '90px');
  await expect(photo.locator('[data-slot="avatar-fallback"]')).toHaveCSS('font-size', '34px');
  await expect(photo.locator('[data-slot="avatar-fallback"]')).toHaveCSS('font-weight', '500');
  await expect(page.getByRole('textbox', { name: 'Apelido', exact: true })).toHaveCount(0);
  await expect(page.locator('#p-nick')).toBeHidden();
  await expect(page.locator('#p-nick')).toHaveValue('Apelido preservado');
  // A conta fica no pé do menu, com a foto ou as iniciais em 32 px.
  const profile = page.getByRole('navigation', { name: 'Menu principal', exact: true }).getByRole('button', { name: session('office').user.name, exact: true });
  await expect(profile.locator('[data-slot="avatar"]')).toHaveCSS('width', '32px');
  await expect(profile.locator('[data-slot="avatar"]')).toHaveCSS('height', '32px');
  await expect(page.getByRole('banner').locator('button[aria-label="Comentários"]')).toBeHidden();
  const currentTab = page.locator('a[data-slot="navigation-menu-link"]', { hasText: 'Identificação' });
  await expect(currentTab).toHaveAttribute('aria-current', 'page');
  await expect(currentTab).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  // Aba atual do Astrea: texto na cor do texto e só a borda inferior no azul 400.
  await expect(currentTab).toHaveCSS('color', await themeColor(page, '--foreground'));
  await expect(currentTab).toHaveCSS('border-bottom-color', await themeColor(page, '--identity-primary-400'));
});

// O app usa a mesma barra lateral do console, com as cores dele: fixa a partir de 768 px, recolhida aos ícones pelo botão
// do cabeçalho, e uma gaveta abaixo disso.
for (const width of [390, 768, 1366]) {
  test(`sidebar do escritório: medidas, recolher e gaveta em ${width}px`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/v1/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
      const json = path === '/auth/me' ? session('office')
        : path === '/alerts/counts' ? { unread: 3 }
        : ['/contacts', '/matters/search', '/lawsuit-monitors'].includes(path)
          ? { items: [], total: 0, grandTotal: 0, nextCursor: null }
          : [];
      await route.fulfill({ json });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/app/contacts');
    const header = page.getByRole('banner');
    const nav = page.getByRole('navigation', { name: 'Menu principal', exact: true });
    const first = nav.getByRole('link', { name: 'Início', exact: true });
    const account = nav.getByRole('button', { name: session('office').user.name, exact: true });
    await expect(header.getByRole('navigation', { name: 'Trilha' })).toHaveText('Contatos');
    if (width < 768) {
      await expect(nav).toHaveCount(0);
      const open = header.getByRole('button', { name: 'Abrir menu', exact: true });
      await open.click();
      await expect(nav).toBeVisible();
      await expect(first).toHaveCSS('height', '44px');
      await page.keyboard.press('Escape');
      await expect(nav).toHaveCount(0);
      await open.click();
      await first.click();
      await expect(nav).toHaveCount(0);
    } else {
      const navWidth = async () => (await nav.boundingBox())!.width;
      const collapse = header.getByRole('button', { name: 'Recolher menu', exact: true });
      const expand = header.getByRole('button', { name: 'Expandir menu', exact: true });
      // Sem escolha guardada, abre recolhido abaixo de 1024 px.
      if (width < 1024) await expand.click();
      await expect.poll(navWidth).toBe(256);
      await expect(first).toHaveCSS('height', '32px');
      await expect(nav.getByRole('link', { name: 'Contatos', exact: true })).toHaveAttribute('aria-current', 'page');
      await page.screenshot({ path: info.outputPath(`escritorio-${width}.png`) });
      await account.click();
      await expect(page.getByRole('menuitem', { name: 'Meu perfil', exact: true })).toBeVisible();
      await page.keyboard.press('Escape');
      await collapse.click();
      await expect.poll(navWidth).toBeLessThan(80);
      await expect(first).toHaveCSS('width', '32px');
      await expect(account).toBeVisible();
      await page.screenshot({ path: info.outputPath(`escritorio-${width}-recolhido.png`) });
      await page.reload();
      await expect.poll(navWidth).toBeLessThan(80);
      await expand.click();
      await expect.poll(navWidth).toBe(256);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  });
}

// O console usa a sidebar-08 do shadcn: menu fixo a partir de 768 px, recolhido aos ícones pelo botão do topo, e uma
// gaveta abaixo disso.
for (const width of [390, 768, 1366]) {
  test(`sidebar do console: medidas, recolher e gaveta em ${width}px`, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/api/v1/**', async (route) => {
      const path = new URL(route.request().url()).pathname.replace('/api/v1', '');
      await route.fulfill({
        json: path === '/auth/me' ? session('admin')
          // Listagens do painel (Contas e usuários) usam a página `{ data, page, pageSize, total }`.
          : path === '/superadmin/tenants' ? { data: [], page: 1, pageSize: 30, total: 0 }
          : [],
      });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/superadmin/accounts');
    const menu = page.getByRole('complementary', { name: 'Menu do Console Admin' });
    const toggle = page.getByRole('banner').getByRole('button', { name: 'Alternar menu', exact: true });
    const first = menu.getByRole('link', { name: 'Início', exact: true });
    await expect(toggle).toBeVisible();
    if (width < 768) {
      await expect(menu).toHaveCount(0);
      await toggle.click();
      await expect(menu).toBeVisible();
      await expect(first).toHaveCSS('height', '44px');
      await first.click();
      await expect(menu).toHaveCount(0);
    } else {
      // Sem escolha guardada, abre recolhido abaixo de 1024 px.
      const width256 = async () => expect.poll(async () => (await menu.boundingBox())?.width).toBe(256);
      if (width < 1024) await toggle.click();
      await width256();
      await expect(first).toHaveCSS('height', '32px');
      await expect(menu.getByRole('link', { name: 'Contas e usuários', exact: true })).toHaveAttribute('aria-current', 'page');
      await page.screenshot({ path: info.outputPath(`console-${width}.png`) });
      await toggle.click();
      await expect.poll(async () => (await menu.boundingBox())!.width).toBeLessThan(80);
      await expect(first).toHaveCSS('width', '32px');
      await expect(menu.getByRole('button', { name: 'Trocar de app', exact: true })).toBeVisible();
      await page.reload();
      await expect.poll(async () => (await menu.boundingBox())!.width).toBeLessThan(80);
      await toggle.click();
      await width256();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(errors).toEqual([]);
  });
}
