import { Fragment, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { IconSetProvider } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import {
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import { adminTabGroups, tabHref, useAdminTabItems, type AdminTabItem } from '@/modules/admin/adminTabs';
import { configKey, type NavConfigKey } from './navLayout';
import { NAV_ROW_ITEM, NavMenuRow, type NavPins } from './NavMenuRow';

const sideItemClass = 'py-0 text-popover-foreground data-[active=true]:bg-accent';

/** Item de uma lista suspensa que abre outra ao lado, com o mouse em cima, no toque ou pelo teclado. */
export function SideMenu({
  label,
  current,
  className,
  children,
}: {
  label: ReactNode;
  current?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className={className} data-active={current}>
        {label}
      </DropdownMenuSubTrigger>
      {/* Fora da lista de cima, que cortaria a do lado. */}
      <DropdownMenuPortal>
        <DropdownMenuSubContent>
          <IconSetProvider value={null}>
            <div className="flex flex-col gap-0.5">{children}</div>
          </IconSetProvider>
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}

const isCurrent = ({ key }: AdminTabItem, pathname: string) => {
  const within = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  return within(tabHref(key)) || (key === 'profile' && within('/app/profile/calendar'));
};

/** As seções que a parte abre ao lado e a que está aberta: sem a seção no endereço, a página abre a primeira. */
function sectionsOf(item: AdminTabItem, current: boolean) {
  const sections = item.sectionMenu?.filter((section) => !section.hidden) ?? [];
  if (sections.length < 2) return { sections: [], open: undefined };
  return {
    sections,
    open: current ? (sections.find((section) => section.active) ?? sections[0]) : undefined,
  };
}

/** As partes das Configurações e as seções delas como itens do menu lateral, para quem as fixou (01/01/2027, pedido do dono). */
export function useSettingsNav() {
  const { pathname } = useLocation();
  const nav: Record<NavConfigKey, { to: string; label: string; icon: ReactNode; active: boolean }> = {};
  for (const item of useAdminTabItems()) {
    if (item.hidden) continue;
    const current = isCurrent(item, pathname);
    const { sections, open } = sectionsOf(item, current);
    nav[configKey(item.key)] = { to: tabHref(item.key), label: item.label, icon: item.icon, active: current };
    for (const section of sections)
      nav[configKey(item.key, section.key)] = {
        to: section.to,
        // Com o nome da parte: "Tarefas" e "Clientes" sozinhos seriam outros itens do menu.
        label: `${item.label} › ${section.label}`,
        icon: section.icon ?? item.icon,
        active: section === open,
      };
  }
  return nav;
}

/**
 * As partes das Configurações na lista do item do menu lateral (01/01/2027, pedido do dono): os grupos do menu da página, e
 * cada um abre os itens dele ao lado. Acesso, Orvya IA e Tabelas abrem também as seções delas. O alfinete de cada parte e de
 * cada seção a fixa no menu.
 */
export function SettingsMenuItems({ pins }: { pins: NavPins }) {
  const { pathname } = useLocation();
  return adminTabGroups(useAdminTabItems()).map(({ label, items }) => (
    <SideMenu
      key={label}
      label={<span className="min-w-0 truncate">{label}</span>}
      current={items.some((item) => isCurrent(item, pathname))}
      className={sideItemClass}
    >
      {items.map((item) => (
        <SettingsMenuItem key={item.key} item={item} current={isCurrent(item, pathname)} pins={pins} />
      ))}
    </SideMenu>
  ));
}

function SettingsMenuItem({ item, current, pins }: { item: AdminTabItem; current: boolean; pins: NavPins }) {
  const { sections, open } = sectionsOf(item, current);
  const row = (key: NavConfigKey, name: string) => ({
    label: name,
    pinned: pins.isPinned(key),
    onPin: () => pins.toggle(key),
  });
  const link = (to: string, here: boolean, content: ReactNode) => (
    <DropdownMenuItem asChild className={NAV_ROW_ITEM} data-active={here}>
      <Link to={to} aria-current={here ? 'page' : undefined}>
        {content}
      </Link>
    </DropdownMenuItem>
  );
  if (!sections.length)
    return (
      <NavMenuRow {...row(configKey(item.key), item.label)}>
        {link(
          tabHref(item.key),
          current,
          <>
            {item.icon}
            <span className="min-w-0 truncate">{item.label}</span>
          </>,
        )}
      </NavMenuRow>
    );
  return (
    <NavMenuRow {...row(configKey(item.key), item.label)} beforeArrow>
      <SideMenu
        label={
          <>
            {item.icon}
            {/* O respiro à direita é o lugar do alfinete. */}
            <span className="min-w-0 truncate pr-6">{item.label}</span>
          </>
        }
        current={current}
        className={cn(NAV_ROW_ITEM, 'pr-2.75')}
      >
        {sections.map((section, index) => (
          <Fragment key={section.key}>
            {section.divider && index > 0 && <DropdownMenuSeparator />}
            <NavMenuRow {...row(configKey(item.key, section.key), `${item.label} › ${section.label}`)}>
              {link(section.to, section === open, <span className="min-w-0 truncate">{section.label}</span>)}
            </NavMenuRow>
          </Fragment>
        ))}
      </SideMenu>
    </NavMenuRow>
  );
}
