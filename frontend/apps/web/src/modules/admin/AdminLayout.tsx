import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Icon, PageHeader, SectionsInMenu, Tabs } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { DropdownMenuItem, DropdownMenuSeparator } from '@orvya/ui/shadcn/dropdown-menu';
import { sidebarNavigationItemClass } from '@orvya/ui/shadcn/sidebar';
import { SettingsActionsSlot } from '@/components/SettingsSection';
import { HoverMenu } from '@/layouts/HoverMenu';
import { usePerms } from '@/lib/auth';
import { useMediaQuery } from '@/modules/matters/useMediaQuery';
import { SettingsSearch } from './SettingsSearch';
import { tabHref, useAdminTabItems, type AdminTabItem, type AdminTabKey } from './adminTabs';

/** A partir daqui o menu lateral cabe ao lado do conteúdo; abaixo, as seções ficam em abas. */
const WIDE = '(min-width: 1024px)';

/**
 * Moldura das Configurações e do Meu perfil, uma área só (31/12/2026, no método do HubSpot): à esquerda, a pesquisa de
 * configurações e o menu em grupos; à direita, a página, com o título, a explicação e a ação principal na mesma linha. Em
 * tela estreita, a mesma lista em abas. Nas páginas de outros módulos, só aparece para quem acessa as configurações; quem
 * chega por outro caminho vê apenas a página do módulo. Quem não administra o escritório vê só as próprias preferências.
 */
export function AdminLayout({
  active,
  heading = true,
  children,
}: {
  active: AdminTabKey;
  /** `false` na página que tem o próprio título (ex.: a edição de um workflow). */
  heading?: boolean;
  children: ReactNode;
}) {
  const perms = usePerms();
  const items = useAdminTabItems();
  const wide = useMediaQuery(WIDE);
  const { hash, key } = useLocation();
  const [actions, setActions] = useState<HTMLElement | null>(null);
  // Pesquisa que leva a outra seção da página já aberta.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash, key]);
  const current = items.find((item) => item.key === active);
  if (!perms.can('admin.access') && current?.group !== 'me') return <>{children}</>;
  const title = (
    <div className="contents">
      <PageHeader title="Configurações" className={wide ? 'mb-3 px-3' : 'mb-3'} />
    </div>
  );
  // O conteúdo fica no mesmo lugar da árvore nas duas larguras: girar o tablet não apaga o que a pessoa preenchia.
  return (
    <SectionsInMenu value={wide}>
      <div className={wide ? 'flex' : undefined}>
        {wide ? (
          <div
            key="menu"
            className="mr-8 -ml-3 min-h-[calc(100dvh-var(--shell-header-h)-var(--shell-top-offset)-6rem)] w-60 shrink-0 border-r border-border pr-3"
          >
            {/* O título e a pesquisa ficam no lugar; só a lista rola. */}
            <div className="sticky top-[calc(var(--shell-header-h)+var(--shell-top-offset)+0.75rem)] flex max-h-[calc(100dvh-var(--shell-header-h)-var(--shell-top-offset)-1.5rem)] flex-col">
              {title}
              <SettingsSearch items={items} bodyClassName="mt-2 min-h-0 flex-1 overflow-y-auto">
                <AdminMenu active={active} items={items} />
              </SettingsSearch>
            </div>
          </div>
        ) : (
          <div key="tabs">
            {title}
            <SettingsSearch items={items} bodyClassName="mt-3 mb-5 overflow-x-auto">
              <Tabs<AdminTabKey>
                value={active}
                renderLink={(item, props, content) => (
                  <Link {...props} to={tabHref(item.key)}>
                    {content}
                  </Link>
                )}
                items={items}
                ariaLabel={MENU_LABEL}
              />
            </SettingsSearch>
          </div>
        )}
        <div key="content" className="min-w-0 flex-1">
          {heading && current?.description && (
            <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 className="section-page-title">{current.label}</h2>
                <p className="m-0 text-sm text-muted-foreground">{current.description}</p>
              </div>
              <div ref={setActions} className="ml-auto flex shrink-0 items-center gap-2 empty:hidden" />
            </div>
          )}
          <SettingsActionsSlot.Provider value={actions}>{children}</SettingsActionsSlot.Provider>
        </div>
      </div>
    </SectionsInMenu>
  );
}

const MENU_LABEL = 'Seções das configurações';

/** Itens da lista, um grupo depois do outro, sem os grupos vazios. */
function groupsOf(items: AdminTabItem[]) {
  const groups: { label: string; items: AdminTabItem[] }[] = [];
  for (const item of items) {
    if (item.hidden) continue;
    const last = groups.at(-1);
    if (last?.label === item.groupLabel) last.items.push(item);
    else groups.push({ label: item.groupLabel, items: [item] });
  }
  return groups;
}

/** Menu em grupos com título, com a altura, o fundo e o ícone dos itens do menu principal. */
function AdminMenu({ active, items }: { active: AdminTabKey; items: AdminTabItem[] }) {
  return (
    <nav aria-label={MENU_LABEL} className="flex flex-col gap-2 pb-2">
      {groupsOf(items).map((group) => (
        <div key={group.label}>
          <h3 className="m-0 flex h-8 items-center px-3.5 text-sm font-normal text-(--identity-neutral-500)">
            {group.label}
          </h3>
          <ul aria-label={group.label} className="m-0 flex list-none flex-col gap-px p-0.5">
            {group.items.map((item) => (
              <AdminMenuItem key={item.key} item={item} open={item.key === active} />
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * O item que tem seções as abre ao lado, com o mouse em cima e sem ação no clique (30/12/2026, pedido do dono; antes, logo
 * abaixo do item aberto).
 */
function AdminMenuItem({ item, open }: { item: AdminTabItem; open: boolean }) {
  const sections = item.sectionMenu?.filter((section) => !section.hidden) ?? [];
  const label = (
    <>
      {item.icon}
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
    </>
  );
  if (sections.length < 2)
    return (
      <li>
        <Link
          to={tabHref(item.key)}
          aria-current={open ? 'page' : undefined}
          className={cn(sidebarNavigationItemClass, 'h-8.5 px-3 no-underline')}
        >
          {label}
        </Link>
      </li>
    );
  // Sem a seção no endereço (/app/integrations), a página abre a primeira.
  const current = open && (sections.find((section) => section.active) ?? sections[0]);
  return (
    <li>
      <HoverMenu
        trigger={
          <button
            type="button"
            aria-current={open || undefined}
            className={cn(
              sidebarNavigationItemClass,
              'h-8.5 cursor-default border-0 bg-transparent px-3 aria-expanded:bg-sidebar-accent',
            )}
          >
            {label}
            <Icon name="angle-right" className="size-3.5! shrink-0" aria-hidden />
          </button>
        }
      >
        {sections.map((section, index) => (
          <Fragment key={section.key}>
            {section.divider && index > 0 && <DropdownMenuSeparator />}
            <DropdownMenuItem
              asChild
              className="py-0 text-popover-foreground no-underline aria-[current=page]:bg-accent"
            >
              <Link to={section.to} aria-current={section === current ? 'page' : undefined}>
                <span className="min-w-0 truncate">{section.label}</span>
              </Link>
            </DropdownMenuItem>
          </Fragment>
        ))}
      </HoverMenu>
    </li>
  );
}
