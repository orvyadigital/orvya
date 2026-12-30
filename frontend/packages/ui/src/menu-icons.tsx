import { useMemo, type ReactNode } from 'react';
import { IconSetProvider, useIconSet, type IconSet } from './icons';
import { MENU_ICONS } from './menu-icon-paths';

/**
 * Ícones das listas suspensas (30/12/2026, pedido do dono): em todo o app, o desenho dos menus do chat do WhatsApp. O que a
 * área já troca na mesma grade (o próprio chat) continua valendo; o que não tem desenho aqui, como as marcas, segue o
 * catálogo. O tamanho e o espaço até o texto ficam no chatwoot.css.
 */
export function MenuIcons({ children }: { children: ReactNode }) {
  const area = useIconSet();
  const icons = useMemo<IconSet>(
    () => ({
      ...MENU_ICONS,
      menu: true,
      paths: area?.viewBox === MENU_ICONS.viewBox ? { ...MENU_ICONS.paths, ...area.paths } : MENU_ICONS.paths,
    }),
    [area],
  );
  return <IconSetProvider value={icons}>{children}</IconSetProvider>;
}
