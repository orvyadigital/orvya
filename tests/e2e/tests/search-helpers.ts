import { expect, type Page } from '@playwright/test';

/** Localiza o campo de busca da página (sempre visível, com 300 px) sem alterar o termo ou o filtro aplicado. */
export async function openPageSearch(page: Page, label: string) {
  const input = page.locator('[data-slot="search-box"]').locator(`input[aria-label=${JSON.stringify(label)}]`);
  // Nos Contatos a pesquisa abre pela lupa do menu.
  const open = page.getByRole('button', { name: label, exact: true });
  await expect(input.or(open).first()).toBeVisible();
  if (!(await input.isVisible())) await open.click();
  await expect(input).toBeVisible();
  return input;
}
