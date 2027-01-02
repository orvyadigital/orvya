import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { as, BASE, expectNoHScroll, U } from './30-helpers';

// Responsivo (375px e 768px) e acessibilidade (axe: nenhuma violação "critical") — login, Área de trabalho,
// administração do escritório e Console Admin.

const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 768, height: 1024 },
];

/** A partir de 768 px o menu fica fixo; no celular, abre numa gaveta. */
async function expectMenu(page: Page, navName: string, width: number) {
  const nav = page.getByRole('navigation', { name: navName });
  if (width < 768) {
    await expect(nav).toHaveCount(0);
    await page.getByRole('button', { name: 'Abrir menu' }).click();
  }
  await expect(nav).toBeInViewport({ ratio: 0.5 });
  await expectNoHScroll(page);
}

for (const vp of VIEWPORTS) {
  test.describe(`responsivo ${vp.width}px`, () => {
    test(`login sem rolagem horizontal (${vp.width}px)`, async ({ browser }) => {
      const ctx = await browser.newContext({ baseURL: BASE, viewport: vp, locale: 'pt-BR' });
      const page = await ctx.newPage();
      await page.goto('/login');
      await expect(page.getByLabel('E-mail')).toBeVisible();
      await expect(page.getByRole('button', { name: /entrar/i })).toBeInViewport();
      await expectNoHScroll(page);
      await ctx.close();
    });

    test(`Área de trabalho: sem rolagem horizontal e com o menu à mão (${vp.width}px)`, async ({ browser }) => {
      const s = await as(browser, U.silva, undefined, { viewport: vp });
      await s.page.goto('/app/workspace');
      await expect(s.page.getByRole('banner')).toBeVisible();
      await s.page.waitForLoadState('networkidle');
      await expectNoHScroll(s.page);
      await expectMenu(s.page, 'Menu principal', vp.width);
      await s.ctx.close();
    });

    test(`Painel do console: sem rolagem horizontal e com o menu à mão (${vp.width}px)`, async ({ browser }) => {
      const s = await as(browser, U.sa, undefined, { viewport: vp });
      await s.page.goto('/superadmin');
      await expect(s.page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
      await s.page.waitForLoadState('networkidle');
      await expectNoHScroll(s.page);
      // No console, a gaveta é só do celular: a partir de 768 px o menu fica fixo.
      const menu = s.page.getByRole('complementary', { name: 'Menu do Console Admin' });
      if (vp.width < 768) {
        await expect(menu).toHaveCount(0);
        await s.page.getByRole('button', { name: 'Alternar menu' }).click();
      }
      await expect(menu).toBeVisible();
      await expectNoHScroll(s.page);
      await s.ctx.close();
    });
  });
}

async function axe(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const critical = r.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  const summary = critical.map((v) => `${v.id}: ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).slice(0, 5).join(' | ')}`);
  expect(summary, 'violações serious/critical').toEqual([]);
}

test('a11y: login sem violações critical', async ({ browser }) => {
  const ctx = await browser.newContext({ baseURL: BASE, locale: 'pt-BR' });
  const page = await ctx.newPage();
  await page.goto('/login');
  await expect(page.getByLabel('E-mail')).toBeVisible();
  await axe(page);
  await ctx.close();
});

test('a11y: configurações do escritório sem violações critical', async ({ browser }) => {
  const s = await as(browser, U.silva);
  for (const [tab, title] of [['access', 'Usuários'], ['office', 'Geral']]) {
    await s.page.goto(`/app/config/${tab}`);
    await expect(s.page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await s.page.waitForLoadState('networkidle');
    await axe(s.page);
  }
  await s.ctx.close();
});

test('a11y: dashboard do Super Admin sem violações critical', async ({ browser }) => {
  const s = await as(browser, U.sa);
  await s.page.goto('/superadmin');
  await expect(s.page.getByRole('heading', { level: 1, name: 'Início' })).toBeVisible();
  await s.page.waitForLoadState('networkidle');
  await axe(s.page);
  await s.ctx.close();
});
