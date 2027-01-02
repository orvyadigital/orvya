import { expect, it } from 'vitest';
import { SITE_ORIGIN, safeReturnUrl, siteOnThisHost, siteUrl } from './siteLinks';

it('os links do app para o site são absolutos, no domínio do build', () => {
  expect(SITE_ORIGIN).toBe('https://orvya.net');
  expect(siteUrl('/ajuda')).toBe('https://orvya.net/ajuda');
  expect(siteUrl('termos')).toBe('https://orvya.net/termos');
  expect(siteUrl('/ajuda/assinatura-eletronica/conectar-o-odsign?x=1#y')).toBe(
    'https://orvya.net/ajuda/assinatura-eletronica/conectar-o-odsign?x=1#y',
  );
  // Nos testes, a página fica em localhost: o site não está no mesmo host.
  expect(siteOnThisHost()).toBe(false);
});

it('depois de sair, volta só para o site ou para um caminho local', () => {
  const app = window.location.origin;
  expect(safeReturnUrl(null)).toBe('/');
  expect(safeReturnUrl('/app')).toBe(`${app}/app`);
  expect(safeReturnUrl('https://orvya.net/planos?ciclo=anual')).toBe('https://orvya.net/planos?ciclo=anual');
  for (const value of [
    '//evil.test/x',
    '/\\evil.test',
    '\\\\evil.test',
    '/\t/evil.test',
    '/\n/evil.test',
    'https://evil.test/planos',
    'https://orvya.net@evil.test/',
    'https://orvya.net.evil.test/',
    'javascript:alert(1)',
  ])
    expect(safeReturnUrl(value), value).toBe('/');
  // O endereço volta completo, e não só o caminho, que lido de novo poderia ser de outro domínio.
  expect(safeReturnUrl('/.//evil.test')).toBe(`${app}//evil.test`);
});
