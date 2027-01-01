import { Fragment, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Icon, IconSetProvider } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import { adminTabGroups, tabHref, useAdminTabItems, type AdminTabItem } from '@/modules/admin/adminTabs';

const itemClass = 'py-0 text-popover-foreground no-underline aria-[current=page]:bg-accent';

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

/**
 * As partes das Configurações na lista do item do menu lateral (01/01/2027, pedido do dono): as mesmas, nos mesmos grupos, do
 * menu da página. O título abre e fecha os itens dele, um grupo por vez, a começar pelo da página aberta. Acesso, Orvya IA e
 * Tabelas abrem as seções delas ao lado.
 */
export function SettingsMenuItems() {
  const { pathname } = useLocation();
  const within = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  const isCurrent = ({ key }: AdminTabItem) =>
    within(tabHref(key)) || (key === 'profile' && within('/app/profile/calendar'));
  const groups = adminTabGroups(useAdminTabItems());
  const [open, setOpen] = useState(
    () => (groups.find(({ items }) => items.some(isCurrent)) ?? groups[0])?.label,
  );
  // A largura é fixa e a altura é sempre a do maior grupo aberto: se mudassem, a lista sairia de baixo do mouse e fecharia.
  const rows = groups.length + Math.max(0, ...groups.map(({ items }) => items.length));
  return (
    <div
      className="flex w-56 flex-col gap-0.5"
      style={{ minHeight: `calc(${rows} * (var(--menu-option-height) + 2px) - 2px)` }}
    >
      {groups.map(({ label, items }) => {
        const expanded = label === open;
        return (
          <Fragment key={label}>
            <DropdownMenuItem
              aria-expanded={expanded}
              className="py-0 text-muted-foreground"
              onSelect={(event) => {
                event.preventDefault();
                setOpen(expanded ? undefined : label);
              }}
            >
              <span className="min-w-0 flex-1 truncate">{label}</span>
              <Icon
                name="angle-down"
                aria-hidden
                className={cn(
                  'size-3.5! shrink-0 transition-transform duration-200 motion-reduce:transition-none',
                  expanded && 'rotate-180',
                )}
              />
            </DropdownMenuItem>
            {expanded && (
              <DropdownMenuGroup aria-label={label} className="flex flex-col gap-0.5">
                {items.map((item) => (
                  <SettingsMenuItem key={item.key} item={item} current={isCurrent(item)} />
                ))}
              </DropdownMenuGroup>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}

function SettingsMenuItem({ item, current }: { item: AdminTabItem; current: boolean }) {
  const sections = item.sectionMenu?.filter((section) => !section.hidden) ?? [];
  const label = (
    <>
      {item.icon}
      <span className="min-w-0 truncate">{item.label}</span>
    </>
  );
  if (sections.length < 2)
    return (
      <DropdownMenuItem asChild className={itemClass}>
        <Link to={tabHref(item.key)} aria-current={current ? 'page' : undefined}>
          {label}
        </Link>
      </DropdownMenuItem>
    );
  // Sem a seção no endereço, a página abre a primeira.
  const open = current && (sections.find((section) => section.active) ?? sections[0]);
  return (
    <SideMenu label={label} current={current} className={cn(itemClass, 'data-[active=true]:bg-accent')}>
      {sections.map((section, index) => (
        <Fragment key={section.key}>
          {section.divider && index > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem asChild className={itemClass}>
            <Link to={section.to} aria-current={section === open ? 'page' : undefined}>
              <span className="min-w-0 truncate">{section.label}</span>
            </Link>
          </DropdownMenuItem>
        </Fragment>
      ))}
    </SideMenu>
  );
}
