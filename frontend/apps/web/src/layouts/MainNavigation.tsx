import { useState, type PointerEvent, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  closestCenter,
  DndContext,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Icon, IconSetProvider, useConfirm } from '@orvya/ui';
import { ChevronRightIcon } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import {
  sidebarNavigationItemClass,
  SidebarGroup,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@orvya/ui/shadcn/sidebar';
import { BetaBadge } from '@/components/BetaBadge';
import { PinIcon } from '@/components/PinIcon';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useLiveEvents } from '@/modules/alerts/live';
import { ActivityTypeIcon } from '@/components/ActivityTypeIcon';
import { CRM_PAGES } from '@/modules/crm/pages';
import { FirstStepsCard } from '@/modules/firstSteps/FirstStepsCard';
import { useFolderCounts, useOdsignEnabled } from '@/modules/odsign/api';
import { useWhatsAppSummary } from '@/modules/whatsapp/api';
import { useBrowserPush } from '@/modules/whatsapp/browserPush';
import GroupNameModal from './GroupNameModal';
import { HoverMenu } from './HoverMenu';
import NavCustomizeModal from './NavCustomizeModal';
import { APP_NAV_ICONS } from './navIcons';
import {
  addGroup,
  dropItem,
  MAX_GROUPS,
  moveGroup,
  isSubKey,
  NAV_CATALOG,
  NAV_KEYS,
  NAV_SUBKEYS,
  neighbor,
  pinItem,
  placeItem,
  placeOf,
  removeGroup,
  updateGroup,
  type NavGroup,
  type NavKey,
  type NavPlace,
  type NavSubKey,
} from './navLayout';
import { OfficeNotices } from './PlanCard';
import { ShellNavCount, ShellSidebar, useShellWide } from './ShellSidebar';
import { useNavLayout } from './useNavLayout';

interface NavItem {
  to: string;
  label: string;
  icon?: ReactNode;
  hidden?: boolean;
  /** Contador à direita (itens a tratar). */
  count?: number;
  countLabel?: string;
  /** Selo "Beta" logo depois do rótulo; no menu recuado, só com o ícone, ele não aparece. */
  beta?: boolean;
  /** Caminho que destaca o item (padrão: o de `to`, sem a consulta). */
  match?: string | string[];
  /** Caminho dentro do de cima que é de outro item. */
  except?: string | string[];
}

/** Item da lista do "Mais": a altura, o ícone e o fundo do item do menu lateral. */
const overflowItemClass =
  'text-popover-foreground no-underline aria-[current=page]:bg-accent data-[active=true]:bg-accent';

/**
 * As opções da linha ("⋮") tomam o lugar do contador com o mouse em cima, com o foco nelas ou abertas. Com o
 * mouse no próprio botão, ou com as opções abertas, o item continua com o fundo cinza do hover.
 */
const ROW_OPTIONS =
  '[&:is(:hover,:has([data-nav-options]:is(:focus-visible,[data-state=open])))_[data-slot=nav-count]]:invisible [&:has([data-nav-options]:is(:hover,[data-state=open]))_:is(.sidebar-nav-item,[data-slot=sidebar-menu-button])]:bg-sidebar-accent';
const OPTIONS_BUTTON =
  'absolute top-1/2 right-1.5 z-10 grid size-6 -translate-y-1/2 cursor-pointer place-items-center rounded-full border border-transparent bg-transparent p-0 text-muted-foreground opacity-0 outline-none group-hover/menu-item:opacity-100 hover:border-border hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[state=open]:border-border data-[state=open]:opacity-100 group-data-[collapsible=icon]:hidden [&_[data-symbol]]:size-4';

function RowOptions({ label, children }: { label: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" data-nav-options="" aria-label={label} title={label} className={OPTIONS_BUTTON}>
          <Icon name="ellipsis-v" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start">
        <IconSetProvider value={null}>{children}</IconSetProvider>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Linha que se arrasta com o mouse; no toque e no teclado, a ordem muda pelas opções e em "Personalizar menu". Recolhida
 * com o grupo, segue montada para a altura ter transição (`data-nav-row`, em styles/global.css), fora do foco e da leitura.
 */
function SortableRow({
  id,
  disabled,
  collapsed,
  children,
}: {
  id: NavKey;
  disabled: boolean;
  collapsed: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id,
    disabled: disabled || collapsed,
  });
  // Na captura, porque os itens que abrem ao lado cancelam o clique do mouse; as listas abertas ficam fora da linha.
  const start = (event: PointerEvent<HTMLLIElement>) => {
    const target = event.target as HTMLElement;
    if (event.pointerType !== 'mouse' || !event.currentTarget.contains(target)) return;
    if (!target.closest('[data-nav-options]')) listeners?.onPointerDown?.(event);
  };
  return (
    <SidebarMenuItem
      ref={setNodeRef}
      onPointerDownCapture={start}
      onDragStart={(event) => event.preventDefault()}
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
      className={cn(!disabled && ROW_OPTIONS, isDragging && 'z-10 opacity-60')}
    >
      {/* Dentro do <li>, porque a linha que se arrasta grava a própria transição nele. */}
      <div data-nav-row={collapsed ? 'closed' : 'open'} inert={collapsed}>
        <div className="min-h-0 min-w-0">
          {/* 1 px entre os itens (desde 09/12/2026; antes, 2 px), por dentro para recolher junto. */}
          <div className="pb-px">{children}</div>
        </div>
      </div>
    </SidebarMenuItem>
  );
}

const HEAD = 'place:';
const headId = (place: NavPlace) => HEAD + place;
/** O lugar de um cabeçalho, ou null quando o alvo é um item. */
const headPlace = (id: string | number) =>
  String(id).startsWith(HEAD) ? String(id).slice(HEAD.length) : null;
/** Cabeçalho que também recebe o item solto nele (no começo do grupo). */
function DropHead({
  place,
  className,
  children,
}: {
  place: NavPlace;
  className?: string;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: headId(place) });
  return (
    <div ref={setNodeRef} className={cn('rounded-full', isOver && 'bg-sidebar-accent', className)}>
      {children}
    </div>
  );
}

type Dialog =
  | { kind: 'customize' }
  | { kind: 'new'; key?: NavKey; back?: boolean }
  | { kind: 'rename'; group: Pick<NavGroup, 'id' | 'name'>; back?: boolean };

/**
 * Menu principal do escritório (31/12/2026, pedido do dono, no método do HubSpot): o Início, os itens fixados soltos, os
 * grupos que recolhem e, sempre à vista no fim, o "Mais", com todas as páginas por assunto. A pessoa fixa, desafixa,
 * arrasta e agrupa do jeito dela, e a escolha fica na conta (navLayout.ts). Quando não cabe, a lista rola.
 */
export function MainNavigation() {
  const perms = usePerms();
  useLiveEvents();
  useBrowserPush();
  const loc = useLocation();
  const { isMobile, setOpen, setOpenMobile, state } = useSidebar();
  // Publicações recebidas a tratar: a mesma consulta da página (o contador muda junto com ela).
  const publicationCounts = useQuery({
    queryKey: ['publications', 'counts'],
    queryFn: ({ signal }) => api.get<{ RECEIVED: number }>('/publications/counts', undefined, { signal }),
    enabled: perms.feature('publications') && perms.can('publications.access'),
    refetchInterval: 5 * 60_000,
  });
  const whatsapp = useWhatsAppSummary();
  const odsignEnabled = useOdsignEnabled();
  const odsignCounts = useFolderCounts(odsignEnabled);
  // Assinatura digital (pela conta ODSign do escritório), entre Cobranças e Cálculos (30/12/2026, pedido do dono), com o ícone e as cores dos
  // demais itens. O contador são os envelopes concluídos, recusados, anulados ou expirados que a pessoa ainda não abriu
  // (some ao abrir cada um); uma API anterior não envia `unseen`, e então segue "Ação necessária" (à espera do usuário do
  // token).
  const odsignUnseen = odsignCounts.data?.unseen;
  const odsign: NavItem = {
    to: '/app/odsign',
    label: 'Assinatura digital',
    icon: <Icon name={APP_NAV_ICONS.signatures} />,
    hidden: !odsignEnabled,
    ...(odsignUnseen === undefined
      ? { count: odsignCounts.data?.action, countLabel: 'aguardando assinatura' }
      : {
          count: odsignUnseen,
          countLabel: odsignUnseen === 1 ? 'envelope com novidade' : 'envelopes com novidade',
        }),
  };
  // Caixa de entrada: as conversas do WhatsApp, logo antes do CRM (30/12/2026, pedido do dono; antes, um subitem dele).
  const inbox: NavItem = {
    to: '/app/crm/conversas',
    label: 'Caixa de entrada',
    icon: <Icon name={APP_NAV_ICONS.inbox} />,
    hidden: !whatsapp.data || (!whatsapp.data.connections.length && !perms.can('admin.access')),
    count: whatsapp.data?.unread,
    countLabel: 'não lidas',
  };
  const [nav, saveNav] = useNavLayout();
  // Os quadros de um tipo só ficam no "Mais" e podem ser fixados. Fixado, é ele que fica marcado na página, e não o Kanban.
  const crmItems = Object.fromEntries(
    CRM_PAGES.map(({ slug, title, type }) => [
      `crm/${slug}`,
      { to: `/app/crm/${slug}`, label: title, icon: <ActivityTypeIcon type={type} /> },
    ]),
  ) as Record<NavSubKey, NavItem>;
  const pinnedSubs = NAV_SUBKEYS.filter((key) => placeOf(nav, key) !== 'hidden').map(
    (key) => crmItems[key].to,
  );
  // CRM, que na tela é "Kanban": sem subitens, abre o quadro com todos os tipos de atividade (31/12/2026, pedido do dono).
  const crm: NavItem = {
    to: '/app/crm',
    label: 'Kanban',
    beta: true,
    icon: <Icon name={APP_NAV_ICONS.crm} />,
    except: [inbox.to, ...pinnedSubs],
  };
  const home: NavItem = {
    to: '/app/workspace',
    label: 'Início',
    icon: <Icon name={APP_NAV_ICONS.workspace} />,
  };
  const items: Record<NavKey, NavItem> = {
    ...crmItems,
    // Item simples: abre a agenda em lista e fica ativo em qualquer visão da agenda.
    calendar: {
      to: '/app/calendar?view=list',
      label: 'Calendário',
      icon: <Icon name={APP_NAV_ICONS.calendar} />,
    },
    inbox,
    crm,
    contacts: { to: '/app/contacts', label: 'Contatos', icon: <Icon name={APP_NAV_ICONS.contacts} /> },
    matters: { to: '/app/matters', label: 'Processos', icon: <Icon name={APP_NAV_ICONS.matters} /> },
    consultations: {
      to: '/app/consultations',
      label: 'Atendimentos',
      icon: <Icon name={APP_NAV_ICONS.consultations} />,
    },
    financial: {
      to: perms.can('financial.access') ? '/app/financial/entries' : '/app/financial/honoraries',
      label: 'Financeiro',
      icon: <Icon name={APP_NAV_ICONS.financial} />,
      hidden: !perms.can('financial.access') && !(perms.can('honoraries.access') && perms.feature('billing')),
      match: '/app/financial',
    },
    charges: {
      to: '/app/charges',
      label: 'Cobranças',
      icon: <Icon name={APP_NAV_ICONS.charges} />,
      hidden: !perms.can('financial.access'),
    },
    signatures: odsign,
    calculations: {
      to: '/app/calculos',
      label: 'Cálculos',
      hidden: !perms.feature('calculations'),
      icon: <Icon name={APP_NAV_ICONS.calculations} />,
    },
    documents: { to: '/app/documents', label: 'Documentos', icon: <Icon name={APP_NAV_ICONS.documents} /> },
    publications: {
      to: '/app/publications',
      label: 'Publicações',
      icon: <Icon name={APP_NAV_ICONS.publications} />,
      hidden: !perms.feature('publications'),
      count: publicationCounts.data?.RECEIVED,
    },
    // Relatórios com o gráfico, e não o documento: Documentos já usa a folha, e os dois ficam lado a lado no menu.
    reports: {
      to: '/app/reports',
      label: 'Relatórios',
      hidden: !perms.feature('reports'),
      icon: <Icon name={APP_NAV_ICONS.reports} />,
      match: ['/app/reports', '/app/dashboards'],
    },
    settings: {
      to: '/app/config',
      label: 'Configurações',
      icon: <Icon name={APP_NAV_ICONS.settings} />,
      hidden: !perms.can('admin.access'),
    },
  };
  const isActive = (i: NavItem) => {
    const within = (path: string) => loc.pathname === path || loc.pathname.startsWith(`${path}/`);
    return [i.match ?? i.to.split('?')[0]].flat().some(within) && ![i.except ?? []].flat().some(within);
  };
  /** Item da lista do "Mais". */
  const menuLink = (i: NavItem, className?: string) => {
    const active = isActive(i);
    return (
      <DropdownMenuItem key={i.to} asChild className={cn(overflowItemClass, className)} data-active={active}>
        <NavLink to={i.to} aria-current={active ? 'page' : 'false'}>
          {i.icon}
          <span className="min-w-0 truncate">{i.label}</span>
          <ShellNavCount count={i.count} label={i.countLabel} />
        </NavLink>
      </DropdownMenuItem>
    );
  };
  const render = (i: NavItem) => (
    <SidebarMenuButton
      tooltip={i.label}
      asChild
      className={sidebarNavigationItemClass}
      isActive={isActive(i)}
    >
      <NavLink to={i.to} draggable={false} aria-current={isActive(i) ? 'page' : 'false'}>
        {i.icon}
        <span className="flex min-w-0 items-center gap-2 text-sm">
          <span className="truncate">{i.label}</span>
          {i.beta && <BetaBadge />}
        </span>
        <ShellNavCount count={i.count} label={i.countLabel} />
      </NavLink>
    </SidebarMenuButton>
  );
  const confirm = useConfirm();
  const wide = useShellWide();
  const iconOnly = wide && state === 'collapsed';
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [category, setCategory] = useState(NAV_CATALOG[0].id);
  const [dragging, setDragging] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const shown = (key: NavKey) => !items[key].hidden;
  // Em "Personalizar menu", o subitem diz de onde é.
  const labels = Object.fromEntries(
    NAV_KEYS.filter(shown).map((key) => [
      key,
      isSubKey(key) ? `${items.crm.label} › ${items[key].label}` : items[key].label,
    ]),
  );
  const closeMenu = () => {
    if (isMobile) setOpenMobile(false);
    else if (!wide) setOpen(false);
  };
  const openDialog = (next: Dialog) => {
    closeMenu();
    setDialog(next);
  };
  const closeDialog = () =>
    setDialog((now) => (now && now.kind !== 'customize' && now.back ? { kind: 'customize' } : null));
  const unpin = (key: NavKey) => void saveNav(placeItem(nav, key, 'hidden'));

  // Só depois do clique que o navegador dispara ao soltar: antes, ele abriria o link que ficou embaixo do mouse.
  const endDrag = () => window.setTimeout(() => setDragging(false), 0);
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    endDrag();
    if (!over || over.id === active.id) return;
    const key = active.id as NavKey;
    const place = headPlace(over.id);
    void saveNav(place ? placeItem(nav, key, place, 0) : dropItem(nav, key, over.id as NavKey));
  };
  const nameOf = (id: string | number) => {
    const place = headPlace(id);
    if (place === 'top') return 'começo do menu';
    if (place) return nav.groups.find((group) => group.id === place)?.name ?? '';
    return items[id as NavKey]?.label ?? '';
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${nameOf(active.id)}: movendo.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} sobre ${nameOf(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) =>
      over ? `${nameOf(active.id)} solto em ${nameOf(over.id)}.` : `${nameOf(active.id)} voltou ao lugar.`,
    onDragCancel: ({ active }) => `${nameOf(active.id)} voltou ao lugar.`,
  };

  const itemOptions = (key: NavKey) => {
    const place = placeOf(nav, key);
    const step = (direction: -1 | 1, label: string, icon: 'arrow-up' | 'arrow-down') => {
      const other = neighbor(nav, key, direction, shown);
      return (
        <DropdownMenuItem disabled={!other} onSelect={() => other && void saveNav(dropItem(nav, key, other))}>
          <Icon name={icon} aria-hidden />
          {label}
        </DropdownMenuItem>
      );
    };
    return (
      <RowOptions label={`Opções de ${items[key].label}`}>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Icon name="folder" aria-hidden />
            Mover para
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent>
              {place !== 'top' && (
                <DropdownMenuItem onSelect={() => void saveNav(placeItem(nav, key, 'top'))}>
                  Fora de grupos
                </DropdownMenuItem>
              )}
              {nav.groups
                .filter((group) => group.id !== place)
                .map((group) => (
                  <DropdownMenuItem
                    key={group.id}
                    onSelect={() => void saveNav(placeItem(nav, key, group.id))}
                  >
                    {group.name}
                  </DropdownMenuItem>
                ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                disabled={nav.groups.length >= MAX_GROUPS}
                onSelect={() => openDialog({ kind: 'new', key })}
              >
                <Icon name="plus" aria-hidden />
                Criar grupo
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
        {step(-1, 'Mover para cima', 'arrow-up')}
        {step(1, 'Mover para baixo', 'arrow-down')}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => unpin(key)}>
          <PinIcon pinned={false} />
          Desafixar do menu
        </DropdownMenuItem>
      </RowOptions>
    );
  };
  const groupOptions = (group: NavGroup) => {
    const index = nav.groups.indexOf(group);
    const step = (other: NavGroup | undefined, label: string, icon: 'arrow-up' | 'arrow-down') => (
      <DropdownMenuItem
        disabled={!other}
        onSelect={() => other && void saveNav(moveGroup(nav, group.id, other.id))}
      >
        <Icon name={icon} aria-hidden />
        {label}
      </DropdownMenuItem>
    );
    return (
      <RowOptions label={`Opções do grupo ${group.name}`}>
        <DropdownMenuItem onSelect={() => openDialog({ kind: 'rename', group })}>
          <Icon name="edit" aria-hidden />
          Renomear grupo
        </DropdownMenuItem>
        {step(nav.groups[index - 1], 'Mover para cima', 'arrow-up')}
        {step(nav.groups[index + 1], 'Mover para baixo', 'arrow-down')}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void saveNav(removeGroup(nav, group.id))}>
          <Icon name="times" aria-hidden />
          Desagrupar
        </DropdownMenuItem>
      </RowOptions>
    );
  };

  /** As linhas de um grupo; as que não estão em `open` ficam recolhidas. */
  const rows = (keys: NavKey[], open = keys) => (
    <SortableContext items={open} strategy={verticalListSortingStrategy}>
      <SidebarMenu className="gap-0">
        {keys.map((key) => (
          <SortableRow key={key} id={key} disabled={isMobile} collapsed={!open.includes(key)}>
            {render(items[key])}
            {!isMobile && itemOptions(key)}
          </SortableRow>
        ))}
      </SidebarMenu>
    </SortableContext>
  );
  const renderNavGroup = (group: NavGroup) => {
    const visible = group.items.filter(shown);
    // Sem nenhum item fixado, o título também sai (31/12/2026, pedido do dono); o grupo segue em "Mover para" e em
    // "Personalizar menu".
    if (!visible.length) return null;
    // Recolhido, segue à vista só a página aberta. No menu recuado, sem os títulos, aparecem todos.
    const keys = group.closed && !iconOnly ? visible.filter((key) => isActive(items[key])) : visible;
    const waiting = group.closed
      ? visible.filter((key) => !keys.includes(key)).reduce((sum, key) => sum + (items[key].count ?? 0), 0)
      : 0;
    const listId = `nav-group-${group.id}`;
    return (
      <SidebarGroup key={group.id} className="px-0.5 py-0">
        {iconOnly ? (
          <hr className="mx-auto my-2 h-px w-6 border-0 bg-border" />
        ) : (
          <DropHead
            place={group.id}
            className={cn('group/menu-item relative mt-3 mb-px', !isMobile && ROW_OPTIONS)}
          >
            <button
              type="button"
              aria-expanded={!group.closed}
              aria-controls={listId}
              onClick={() => void saveNav(updateGroup(nav, group.id, { closed: !group.closed }))}
              className={cn(
                'flex h-8 w-full min-w-0 cursor-pointer items-center gap-2 rounded-full border-0 bg-transparent px-3 text-left text-[13px] font-bold text-(--identity-neutral-500) outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring',
                // Espaço das opções e da seta, que só aparecem com o mouse em cima.
                !isMobile && 'group-hover/menu-item:pr-15 focus-visible:pr-15',
              )}
            >
              <span className="min-w-0 flex-1 truncate">{group.name}</span>
              <ShellNavCount count={waiting} />
              {/* A seta à direita, antes das opções, só com o mouse em cima ou no foco; no toque, que não tem isso, sempre à vista. */}
              <span
                data-nav-arrow=""
                className={cn(
                  'grid size-4 shrink-0 place-items-center transition-[rotate,opacity] duration-200 [&_[data-symbol]]:size-4',
                  group.closed && '-rotate-90',
                  !isMobile &&
                    'absolute right-8 opacity-0 group-hover/menu-item:opacity-100 [:focus-visible>&]:opacity-100 [@media(hover:none)]:static [@media(hover:none)]:opacity-100',
                )}
              >
                <Icon name="angle-down" aria-hidden />
              </span>
            </button>
            {!isMobile && groupOptions(group)}
          </DropHead>
        )}
        <div id={listId}>{rows(visible, keys)}</div>
      </SidebarGroup>
    );
  };

  // "Mais": todas as páginas por assunto, com o alfinete de fixar e desafixar.
  const catalog = NAV_CATALOG.map(({ id, name, items: keys }) => ({
    id,
    label: name,
    keys: keys.filter(shown),
  })).filter(({ keys }) => keys.length > 0);
  const current = catalog.find(({ id }) => id === category) ?? catalog[0];
  // O quadro de um tipo, desafixado, já marca o Kanban.
  const hiddenItems = nav.hidden.filter((key) => !isSubKey(key) && shown(key)).map((key) => items[key]);
  const pinToggle = (key: NavKey) => {
    const pinned = placeOf(nav, key) !== 'hidden';
    const label = `${pinned ? 'Desafixar' : 'Fixar'} ${items[key].label} ${pinned ? 'do' : 'no'} menu`;
    return (
      <DropdownMenuItem
        aria-label={label}
        title={label}
        className="size-(--menu-option-height) shrink-0 justify-center p-0!"
        onSelect={(event) => {
          event.preventDefault();
          if (pinned) unpin(key);
          else void saveNav(pinItem(nav, key));
        }}
      >
        <PinIcon pinned={pinned} className="size-4! text-foreground" />
      </DropdownMenuItem>
    );
  };
  // A altura do assunto com mais linhas, para a lista não mudar de tamanho ao passar de um para outro (31/12/2026).
  const moreRows = Math.max(catalog.length, ...catalog.map(({ keys }) => keys.length));
  const more = (
    <SidebarGroup className="px-0.5 pt-1 pb-0">
      <SidebarMenu>
        <SidebarMenuItem>
          {/* Abre só com o mouse em cima, sem ação no clique (30/12/2026, pedido do dono); no toque, ao tocar. No celular o
              menu ocupa a tela inteira: a lista abre para cima. */}
          <HoverMenu
            side={isMobile ? 'top' : 'right'}
            align={isMobile ? 'start' : 'end'}
            className="w-[min(24rem,calc(100vw-1.5rem))]"
            trigger={
              <SidebarMenuButton
                className={cn(sidebarNavigationItemClass, 'cursor-default aria-expanded:bg-sidebar-accent')}
                isActive={hiddenItems.some(isActive)}
              >
                <Icon name="ellipsis-h" />
                <span className="min-w-0 flex-1 truncate text-sm">Mais</span>
                <ShellNavCount count={hiddenItems.reduce((sum, item) => sum + (item.count ?? 0), 0)} />
                <ChevronRightIcon className="ml-auto group-data-[collapsible=icon]:hidden" />
              </SidebarMenuButton>
            }
          >
            <div
              className="grid grid-cols-[2fr_3fr]"
              style={{ minHeight: `calc(${moreRows} * (var(--menu-option-height) + 2px) - 2px)` }}
            >
              <div className="flex min-w-0 flex-col gap-0.5 border-r border-border pr-1">
                {catalog.map(({ id, label }) => (
                  <DropdownMenuItem
                    key={id}
                    data-active={id === current?.id}
                    className={cn(overflowItemClass, 'min-h-9')}
                    onFocus={() => setCategory(id)}
                    onSelect={(event) => {
                      event.preventDefault();
                      setCategory(id);
                    }}
                  >
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    <ChevronRightIcon aria-hidden className="size-4! shrink-0" />
                  </DropdownMenuItem>
                ))}
              </div>
              <div className="flex min-w-0 flex-col gap-0.5 pl-1">
                {current?.keys.map((key) => (
                  <div key={key} className="flex min-w-0 items-center gap-0.5">
                    {menuLink(items[key], 'min-h-9 min-w-0 flex-1')}
                    {pinToggle(key)}
                  </div>
                ))}
              </div>
            </div>
          </HoverMenu>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  );

  // Os itens fora de grupos; no padrão, nenhum.
  const loose = nav.top.filter(shown);

  return (
    <>
      <ShellSidebar
        id="main-navigation"
        label="Menu principal"
        className="px-1.5"
        more={more}
        notice={
          <>
            <FirstStepsCard />
            <OfficeNotices />
          </>
        }
        onCustomize={() => openDialog({ kind: 'customize' })}
      >
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={{ announcements }}
          onDragStart={() => setDragging(true)}
          onDragCancel={endDrag}
          onDragEnd={onDragEnd}
        >
          <div className={cn(dragging && 'cursor-grabbing select-none [&_a]:pointer-events-none')}>
            {/* Itens a 8 px das bordas do menu (6 px da navegação + 2 px do grupo; 17/12/2026, antes 14 px). */}
            <SidebarGroup className="px-0.5 py-0">
              <DropHead place="top">
                <SidebarMenu>
                  <SidebarMenuItem>{render(home)}</SidebarMenuItem>
                </SidebarMenu>
              </DropHead>
              {loose.length > 0 && (
                <>
                  <hr className="mx-3 my-2 h-px border-0 bg-border group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:w-6" />
                  {rows(loose)}
                </>
              )}
            </SidebarGroup>
            {nav.groups.map(renderNavGroup)}
          </div>
        </DndContext>
      </ShellSidebar>
      {dialog?.kind === 'customize' && (
        <NavCustomizeModal
          nav={nav}
          labels={labels}
          onChange={(next) => void saveNav(next)}
          onNewGroup={() => setDialog({ kind: 'new', back: true })}
          onRename={(group) => setDialog({ kind: 'rename', group, back: true })}
          onReset={async () => {
            const ok = await confirm({
              title: 'Restaurar o menu padrão?',
              message: 'Os grupos que você criou, os nomes e a ordem dos itens serão desfeitos.',
              confirmLabel: 'Restaurar',
            });
            if (ok) void saveNav(null);
          }}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'new' && (
        <GroupNameModal
          title="Novo grupo"
          confirmLabel="Criar"
          onSave={(name) => void saveNav(addGroup(nav, `g${Date.now().toString(36)}`, name, dialog.key))}
          onClose={closeDialog}
        />
      )}
      {dialog?.kind === 'rename' && (
        <GroupNameModal
          title="Renomear grupo"
          initial={dialog.group.name}
          confirmLabel="Salvar"
          onSave={(name) => void saveNav(updateGroup(nav, dialog.group.id, { name }))}
          onClose={closeDialog}
        />
      )}
    </>
  );
}
