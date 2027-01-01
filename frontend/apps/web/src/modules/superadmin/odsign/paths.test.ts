import { matchRoutes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ADMIN_NAV, GENERAL_NAV, ODSIGN_NAV } from '@/layouts/superAdminNav';
import { routes } from '../routes';
import { fromOdsign, odsPath } from './paths';

/** A página do console de um endereço, ou null quando cai em "Página não encontrada". */
const page = (to: string) => {
  const found = matchRoutes([{ path: '/superadmin', children: routes }], to.split(/[?#]/)[0]);
  const last = found?.at(-1)?.route;
  return last && last.path !== '*' ? last : null;
};

describe('endereços do ODSign no console', () => {
  it('todo destino dos menus e todo endereço montado têm página', () => {
    const { settings: _settings, ...byId } = odsPath;
    const built = Object.values(byId).map((to) => (to as (id: string) => string)('7'));
    const menus = [...GENERAL_NAV, ...ADMIN_NAV, ...ODSIGN_NAV].flatMap((entry) => [
      entry.to,
      ...(entry.children ?? []).map((child) => child.to),
    ]);
    for (const to of [...menus, ...built, odsPath.settings('mobile')]) expect(page(to), to).not.toBeNull();
    expect(page('/superadmin/odsign/nao-existe')).toBeNull();
  });

  it.each([
    ['https://app.odsign.com.br/superadmin', '/superadmin/odsign'],
    ['/superadmin/contas?view=trial', '/superadmin/odsign/accounts?view=trial'],
    ['/superadmin/contas/12?tab=billing', '/superadmin/odsign/accounts/12?tab=billing'],
    ['/superadmin/usuarios/3', '/superadmin/odsign/accounts/users/3'],
    ['/superadmin/links-curtos?q=promo', '/superadmin/odsign/accounts/links?q=promo'],
    ['/superadmin/equipe?user=3', '/superadmin/team?tab=odsign&user=3'],
    ['/superadmin/origem', '/superadmin/odsign/acquisition'],
    ['/superadmin/funcionalidades', '/superadmin/odsign/plans/functions'],
    ['/superadmin/whatsapp?tab=envios', '/superadmin/odsign/integrations/whatsapp?tab=envios'],
    ['/superadmin/planos/cupons', '/superadmin/odsign/plans/coupons'],
    ['/superadmin/dashboard#provas', '/superadmin/odsign/system#provas'],
    ['/superadmin/configuracoes/gerais', '/superadmin/odsign/settings'],
    ['/superadmin/configuracoes/apps', '/superadmin/odsign/settings?tab=mobile'],
    // O nome do host e o DNS são do servidor, que é um só para os dois apps.
    ['/superadmin/configuracoes/vps', '/superadmin/server'],
  ])('traduz %s', (from, to) => {
    expect(fromOdsign(from)).toBe(to);
    expect(page(to)).not.toBeNull();
  });

  it('o que não tem página aqui não vira link', () => {
    for (const href of [null, '', '/superadmin/cli', '/envelopes/1', 'javascript:alert(1)'])
      expect(fromOdsign(href), String(href)).toBeNull();
  });
});
