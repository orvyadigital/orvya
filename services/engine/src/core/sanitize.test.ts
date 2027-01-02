import { expect, it } from 'vitest';
import { cleanHtml } from './sanitize';

it('a lista numerada guarda o número em que começa', () => {
  const html = '<ol start="2"><li><p>Segundo</p></li></ol>';
  expect(cleanHtml(html)).toBe(html);
  for (const start of ['-1', '2x', '1.5', '', '1234567890']) expect(cleanHtml(`<ol start="${start}" class="x"><li>a</li></ol>`)).toBe('<ol><li>a</li></ol>');
  expect(cleanHtml('<ul start="2"><li start="2">a</li></ul>')).toBe('<ul><li>a</li></ul>');
});

it('o link guarda só os endereços permitidos', () => {
  for (const href of ['https://exemplo.com.br', 'mailto:a@exemplo.com.br', 'tel:+5541999990000']) expect(cleanHtml(`<a href="${href}">a</a>`)).toContain(`href="${href}"`);
  for (const href of ['javascript:alert(1)', 'data:text/html,x', 'sms:+5541999990000']) expect(cleanHtml(`<a href="${href}">a</a>`)).not.toContain('href');
});
