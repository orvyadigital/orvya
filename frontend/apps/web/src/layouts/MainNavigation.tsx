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
  DropdownMenuSeparator,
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
import { HoverMenu } from './HoverMenu';
import NavCustomizeModal from './NavCustomizeModal';
import { APP_NAV_ICONS } from './navIcons';
import {
  dropItem,
  isSubKey,
  NAV_KEYS,
  NAV_SUBKEYS,
  neighbor,
  pinItem,
  placeItem,
  placeOf,
  type NavKey,
  type NavSubKey,
} from './navLayout';
import { OfficeNotices } from './PlanCard';
import { SettingsMenuItems, SideMenu } from './SettingsMenu';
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
const overflowItemClass = 'text-popover-foreground no-underline bg-transparent!';
/** A linha do "Mais": o link e o alfinete num item só, com o fundo na linha inteira (01/01/2027, pedido do dono). */
const overflowRowClass =
  'group/more relative flex min-w-0 items-center rounded-(--menu-option-radius) has-[[data-active=true]]:bg-accent has-[[data-highlighted],[data-state=open]]:bg-(--cw-alpha-2)';

/**
 * As opções da linha ("⋮") tomam o lugar do contador e da seta com o mouse em cima, com o foco nelas ou abertas. Com o
 * mouse no próprio botão, ou com as opções abertas, o item continua com o fundo cinza do hover.
 */
const ROW_OPTIONS =
  '[&:is(:hover,:has([data-nav-options]:is(:focus-visible,[data-state=open])))_:is([data-slot=nav-count],[data-slot=nav-chevron])]:invisible [&:has([data-nav-options]:is(:hover,[data-state=open]))_:is(.sidebar-nav-item,[data-slot=sidebar-menu-button])]:bg-sidebar-accent';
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

/** Linha que se arrasta com o mouse; no toque e no teclado, a ordem muda pelas opções e em "Personalizar menu". */
function SortableRow({ id, disabled, children }: { id: NavKey; disabled: boolean; children: ReactNode }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id, disabled });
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
      {children}
    </SidebarMenuItem>
  );
}

/** O alvo do Início: o item solto nele vai para o começo do menu. */
const START = 'start';
function DropStart({ children }: { children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: START });
  return (
    <div ref={setNodeRef} className={cn('rounded-full', isOver && 'bg-sidebar-accent')}>
      {children}
    </div>
  );
}

/**
 * Menu principal do escritório (31/12/2026, pedido do dono): o Início, os itens fixados, todos em sequência e sem grupos, e,
 * sempre à vista no fim, o "Mais", com as páginas que não estão fixadas. A pessoa fixa, desafixa e arrasta do jeito dela, e
 * a escolha fica na conta (navLayout.ts). Quando não cabe, a lista rola.
 */
export function MainNavigation() {
  const perms = usePerms();
  useLiveEvents();
  useBrowserPush();
  const loc = useLocation();
  const { isMobile, setOpen, setOpenMobile } = useSidebar();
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
      // As partes que abrem pela lista dele. Modelos de documento segue com Documentos.
      match: ['/app/config', '/app/profile', '/app/integrations', '/app/workflows', '/app/plan'],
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
  // Configurações: as partes abrem ao lado, com o mouse em cima e sem ação no clique, como no "Mais" (01/01/2027, pedido do dono).
  // No celular, sem espaço ao lado, o item abre a página, que tem as mesmas partes em abas.
  const renderSettings = (i: NavItem) => (
    <HoverMenu
      trigger={
        <SidebarMenuButton
          className={cn(sidebarNavigationItemClass, 'cursor-default aria-expanded:bg-sidebar-accent')}
          isActive={isActive(i)}
        >
          {i.icon}
          <span className="min-w-0 flex-1 truncate text-sm">{i.label}</span>
          <ChevronRightIcon
            data-slot="nav-chevron"
            className="ml-auto group-data-[collapsible=icon]:hidden"
          />
        </SidebarMenuButton>
      }
    >
      <SettingsMenuItems />
    </HoverMenu>
  );
  const confirm = useConfirm();
  const wide = useShellWide();
  const [customizing, setCustomizing] = useState(false);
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
  const customize = () => {
    closeMenu();
    setCustomizing(true);
  };
  const unpin = (key: NavKey) => void saveNav(placeItem(nav, key, 'hidden'));

  // Só depois do clique que o navegador dispara ao soltar: antes, ele abriria o link que ficou embaixo do mouse.
  const endDrag = () => window.setTimeout(() => setDragging(false), 0);
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    endDrag();
    if (!over || over.id === active.id) return;
    const key = active.id as NavKey;
    void saveNav(over.id === START ? placeItem(nav, key, 'top', 0) : dropItem(nav, key, over.id as NavKey));
  };
  const nameOf = (id: string | number) =>
    id === START ? 'começo do menu' : (items[id as NavKey]?.label ?? '');
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${nameOf(active.id)}: movendo.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} sobre ${nameOf(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) =>
      over ? `${nameOf(active.id)} solto em ${nameOf(over.id)}.` : `${nameOf(active.id)} voltou ao lugar.`,
    onDragCancel: ({ active }) => `${nameOf(active.id)} voltou ao lugar.`,
  };

  const itemOptions = (key: NavKey) => {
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
  // "Mais": só o que não está fixado no menu, numa lista só e sem assuntos (31/12/2026, pedido do dono), com o alfinete de
  // fixar. Com tudo fixado, ele não aparece; desafixar é pelas opções do item ou em "Personalizar menu".
  const moreKeys = NAV_KEYS.filter((key) => shown(key) && placeOf(nav, key) === 'hidden');
  // O quadro de um tipo, desafixado, já marca o Kanban.
  const hiddenItems = moreKeys.filter((key) => !isSubKey(key)).map((key) => items[key]);
  const pinButton = (key: NavKey, beforeArrow = false) => (
    <DropdownMenuItem
      aria-label={`Fixar ${items[key].label} no menu`}
      title={`Fixar ${items[key].label} no menu`}
      // Só aparece com o mouse ou o foco na linha; no toque, sempre. Sem fundo próprio: com o mouse em cima, só o ícone
      // clareia. Em Configurações, fica antes da seta, por cima do item.
      className={cn(
        'size-(--menu-option-height) shrink-0 justify-center bg-transparent! p-0! opacity-0 group-hover/more:opacity-100 group-has-[[data-highlighted]]/more:opacity-100 data-highlighted:*:opacity-60 pointer-coarse:opacity-100',
        beforeArrow ? 'absolute right-6' : 'mr-1',
      )}
      onSelect={(event) => {
        event.preventDefault();
        void saveNav(pinItem(nav, key));
      }}
    >
      <PinIcon pinned={false} className="size-4! text-foreground" />
    </DropdownMenuItem>
  );
  const more = moreKeys.length > 0 && (
    <SidebarGroup className="px-0.5 pt-1 pb-0">
      <SidebarMenu>
        <SidebarMenuItem>
          {/* Abre só com o mouse em cima, sem ação no clique (30/12/2026, pedido do dono); no toque, ao tocar. No celular o
              menu ocupa a tela inteira: a lista abre para cima. */}
          <HoverMenu
            side={isMobile ? 'top' : 'right'}
            align={isMobile ? 'start' : 'end'}
            className="w-[min(16rem,calc(100vw-1.5rem))]"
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
            {moreKeys.map((key) => (
              <div key={key} className={overflowRowClass}>
                {key === 'settings' && !isMobile ? (
                  <SideMenu
                    label={
                      <>
                        {items[key].icon}
                        <span className="min-w-0 truncate">{items[key].label}</span>
                      </>
                    }
                    current={isActive(items[key])}
                    className={cn(overflowItemClass, 'min-h-9 min-w-0 flex-1 pr-2.75')}
                  >
                    <SettingsMenuItems />
                  </SideMenu>
                ) : (
                  menuLink(items[key], 'min-h-9 min-w-0 flex-1')
                )}
                {pinButton(key, key === 'settings' && !isMobile)}
              </div>
            ))}
          </HoverMenu>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  );

  const pinnedKeys = nav.top.filter(shown);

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
        onCustomize={customize}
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
              {/* 1 px entre os itens (desde 09/12/2026; antes, 2 px). */}
              <div className="flex flex-col gap-px">
                <DropStart>
                  <SidebarMenu>
                    <SidebarMenuItem>{render(home)}</SidebarMenuItem>
                  </SidebarMenu>
                </DropStart>
                <SortableContext items={pinnedKeys} strategy={verticalListSortingStrategy}>
                  <SidebarMenu className="gap-px">
                    {pinnedKeys.map((key) => (
                      <SortableRow key={key} id={key} disabled={isMobile}>
                        {key === 'settings' && !isMobile ? renderSettings(items[key]) : render(items[key])}
                        {!isMobile && itemOptions(key)}
                      </SortableRow>
                    ))}
                  </SidebarMenu>
                </SortableContext>
              </div>
            </SidebarGroup>
          </div>
        </DndContext>
      </ShellSidebar>
      {customizing && (
        <NavCustomizeModal
          nav={nav}
          labels={labels}
          onChange={(next) => void saveNav(next)}
          onReset={async () => {
            const ok = await confirm({
              title: 'Restaurar o menu padrão?',
              message: 'A ordem e a escolha dos itens fixados serão desfeitas.',
              confirmLabel: 'Restaurar',
            });
            if (ok) void saveNav(null);
          }}
          onClose={() => setCustomizing(false)}
        />
      )}
    </>
  );
}
