import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Icon, ICON_PATHS } from '@orvya/ui';
import { APP_NAV_ICONS } from './navIcons';
import { ADMIN_NAV } from './superAdminNav';

afterEach(cleanup);

/** Símbolo de cada destino do menu do Console Admin, como ele aparece na tela. */
function adminSymbols() {
  const { container, unmount } = render(
    <>
      {ADMIN_NAV.map(({ to, icon }) => (
        <span key={to}>{icon}</span>
      ))}
    </>,
  );
  const symbols = [...container.querySelectorAll<HTMLElement>('[data-symbol]')].map(
    (element) => element.dataset.symbol ?? '',
  );
  unmount();
  return symbols;
}

describe('ícones do menu lateral', () => {
  it('são regulares (contorno) também no item ativo, no menu do escritório e no do Super Admin', () => {
    const icons = [
      ...Object.values(APP_NAV_ICONS).map((name) => <Icon key={name} name={name} />),
      ...ADMIN_NAV.map(({ icon }) => icon),
    ];
    for (const icon of icons) {
      const { container, unmount } = render(<>{icon}</>);
      const symbol = container.querySelector<HTMLElement>('[data-symbol]');
      const name = symbol?.dataset.symbol as keyof typeof ICON_PATHS;
      // O do Orvya IA tem duas cores, em dois traçados: juntos, são o desenho inteiro.
      const drawing = [...(symbol?.querySelectorAll('path') ?? [])]
        .map((path) => path.getAttribute('d'))
        .join('');
      expect(drawing).toBe(ICON_PATHS[name].d);
      unmount();
    }
    for (const [item, name] of Object.entries(APP_NAV_ICONS)) expect(name in ICON_PATHS, item).toBe(true);
  });

  it('não repetem o desenho entre destinos, nem entre os dois menus para funções diferentes', () => {
    const app: string[] = Object.values(APP_NAV_ICONS);
    expect(new Set(app).size).toBe(app.length);
    const admin = adminSymbols();
    expect(new Set(admin).size).toBe(admin.length);
    // Só o Início e as configurações têm o mesmo desenho nos dois menus: são a mesma função.
    expect(app.filter((symbol) => admin.includes(symbol)).sort()).toEqual(['cog', 'home']);
    expect(APP_NAV_ICONS.signatures).toBe('odsign');
    expect(APP_NAV_ICONS.consultations).toBe('user-calendar');
  });
});
