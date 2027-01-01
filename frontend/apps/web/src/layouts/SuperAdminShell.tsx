import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Avatar, Icon, IconButton, IconSetProvider, LogoSymbol, useToastPosition } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@orvya/ui/shadcn/collapsible';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@orvya/ui/shadcn/sheet';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@orvya/ui/shadcn/sidebar';
import { hasPlatformArea, hasPlatformPermission } from '@orvya/shared';
import { RecoveryBoundary } from '@/components/RecoveryBoundary';
import { useMyPhoto } from '@/lib/myPhoto';
import { useMe } from '@/lib/auth';
import { DARK_MODE_ENABLED, getAppTheme, setAppTheme, subscribeAppTheme } from '@/lib/theme';
import { OdsignSymbol } from '@/modules/odsign/OdsignSymbol';
import { useOdsConnection } from '@/modules/superadmin/odsign/client';
import { OdsNoticesBell } from '@/modules/superadmin/odsign/Notices';
import {
  activeChild,
  ADMIN_APPS,
  adminAppOf,
  isNavItemActive,
  visibleNav,
  type AdminApp,
  type AdminNavItem,
} from './superAdminNav';
import { CONSOLE_ICONS } from './superAdminIcons';
import { useShellSignOut } from './ShellUser';
import { COMMAND_SHORTCUT, Kbd, SuperAdminCommandBar, type CommandItem } from './SuperAdminCommandBar';

/*
 * Shell do console admin na `sidebar-08` do shadcn (31/12/2026, pedido do dono), com o desenho em
 * styles/superadmin-rhea.css:
 * - a partir de 768 px, menu lateral de 256 px direto no fundo cinza (a marca, o seletor Dashboard, Orvya e ODSign, os destinos
 *   em sequência, com submenus que abrem e fecham, e a conta no pé) e o conteúdo num painel arredondado ao lado. O botão do
 *   topo, ou Ctrl+B, recolhe o menu aos ícones, e a escolha fica no navegador;
 * - no alto do painel, a barra com esse botão, a trilha (app › destino › página), a busca (⌘K) e os avisos;
 * - abaixo de 768 px, o mesmo menu numa gaveta à esquerda.
 */

/** Menu recolhido, lembrado neste navegador; sem escolha, abre recolhido em telas estreitas. */
const COLLAPSED_KEY = 'orvya.console.collapsed';
function readOpen() {
  try {
    const saved = window.localStorage.getItem(COLLAPSED_KEY);
    if (saved) return saved !== '1';
  } catch {
    /* armazenamento indisponível: vale só nesta aba */
  }
  return window.innerWidth >= 1024;
}
function writeOpen(open: boolean) {
  try {
    window.localStorage.setItem(COLLAPSED_KEY, open ? '0' : '1');
  } catch {
    /* idem */
  }
}

/** Um destino do menu, com o submenu quando tem mais de uma página. Abre sozinho na área aberta. */
function NavItem({ item }: { item: AdminNavItem }) {
  const { pathname, search } = useLocation();
  const active = isNavItemActive(item, pathname);
  const children = item.children ?? [];
  const nested = children.length > 1;
  const current = active ? activeChild(children, pathname, search) : undefined;
  const [open, setOpen] = useState(active);
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    setOpen(active);
  }
  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <SidebarMenuItem>
        <SidebarMenuButton
          asChild
          tooltip={item.label}
          isActive={active && !(nested && open && current)}
          className={cn(nested && 'pr-9!')}
        >
          <Link to={item.to} aria-current={active ? 'page' : undefined} className="no-underline">
            {item.icon}
            <span className="group-data-[collapsible=icon]:sr-only">{item.label}</span>
          </Link>
        </SidebarMenuButton>
        {nested && (
          <>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                aria-label={`Páginas de ${item.label}`}
                className="absolute top-1.5 right-1.5 flex size-5 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-0 text-sidebar-foreground outline-none transition-transform group-data-[collapsible=icon]:hidden after:absolute after:-inset-1.5 hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-sidebar-ring data-[state=open]:rotate-90 in-data-[mobile=true]:top-1 in-data-[mobile=true]:size-9"
              >
                <Icon name="angle-right" />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <SidebarMenuSub>
                {children.map((child) => (
                  <SidebarMenuSubItem key={child.to}>
                    <SidebarMenuSubButton asChild isActive={child === current}>
                      <Link
                        to={child.to}
                        aria-current={child === current ? 'page' : undefined}
                        className="no-underline"
                      >
                        <Icon name={child.icon} />
                        <span>{child.label}</span>
                      </Link>
                    </SidebarMenuSubButton>
                  </SidebarMenuSubItem>
                ))}
              </SidebarMenuSub>
            </CollapsibleContent>
          </>
        )}
      </SidebarMenuItem>
    </Collapsible>
  );
}

/** Destinos em sequência, sem rótulo de grupo (01/01/2027, pedido do dono); a ordem é a de `superAdminNav.tsx`. */
function NavList({ items }: { items: AdminNavItem[] }) {
  return (
    <SidebarGroup>
      <SidebarMenu className="list-none p-0">
        {items.map((item) => (
          <NavItem key={item.to} item={item} />
        ))}
      </SidebarMenu>
    </SidebarGroup>
  );
}

/** Versão do console, que é dos dois apps. A de cada app fica no Sistema dele. */
const CONSOLE_VERSION = '1.0.0';

/** Nome da empresa e a versão do console, só texto. Com o menu recolhido, não aparece. */
function Brand() {
  return (
    <div className="grid px-3 py-1.5 leading-tight group-data-[collapsible=icon]:hidden">
      <span className="truncate text-sm font-semibold">Orvya Digital</span>
      <span className="truncate text-xs text-muted-foreground">Console v{CONSOLE_VERSION}</span>
    </div>
  );
}

/** Um app do seletor, com a primeira página que a pessoa abre nele. */
type AppEntry = (typeof ADMIN_APPS)[number];

/** O que é cada app, embaixo do nome dele no seletor, quando não há versão a mostrar. */
const APP_ABOUT: Record<AdminApp, string> = {
  general: 'Visão geral dos apps',
  orvya: 'Gestão para escritórios',
  odsign: 'Assinatura digital',
};

/** A descrição de cada app no seletor: a versão no ar do Orvya e do ODSign (01/01/2027, pedido do dono). */
function useAppDescription() {
  const { appVersion } = useMe();
  const ods = useOdsConnection();
  const versions: Partial<Record<AdminApp, string | null>> = { orvya: appVersion, odsign: ods.data?.version };
  return (app: AdminApp) => (versions[app] ? `Versão ${versions[app]}` : APP_ABOUT[app]);
}

/** Símbolo de cada visão do console: as marcas na cor oficial (01/01/2027, pedido do dono) e o Dashboard na do texto. */
const APP_ICON: Record<AdminApp, ReactNode> = {
  general: <Icon name="layout-dashboard" />,
  orvya: (
    <span aria-hidden data-slot="icon" data-symbol="orvya" className="app-icon">
      <LogoSymbol />
    </span>
  ),
  odsign: <OdsignSymbol />,
};

/** O símbolo do app num quadrado com borda e cantos de 6 px (01/01/2027, pedido do dono). */
function AppTile({ app }: { app: AdminApp }) {
  return (
    <span
      aria-hidden
      data-app-tile=""
      className="flex size-8 shrink-0 items-center justify-center rounded-[6px] border border-border bg-card"
    >
      {APP_ICON[app]}
    </span>
  );
}

/** O que o console mostra: Dashboard, Orvya ou ODSign, numa lista suspensa. Com o menu recolhido, só o ícone do atual. */
function AppSwitch({ app, apps }: { app: AdminApp; apps: AppEntry[] }) {
  const { state, isMobile } = useSidebar();
  const collapsed = state === 'collapsed' && !isMobile;
  const current = apps.find((item) => item.key === app)!;
  const describe = useAppDescription();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        {collapsed ? (
          <SidebarMenuButton
            tooltip="Trocar de app"
            aria-label="Trocar de app"
            className="cursor-pointer border-0 bg-transparent"
          >
            {APP_ICON[app]}
          </SidebarMenuButton>
        ) : (
          <SidebarMenuButton
            data-app-switch=""
            aria-label={`Trocar de app: ${current.label}, ${describe(app)}`}
            size="lg"
            className="cursor-pointer gap-2 border-0 px-2"
          >
            <AppTile app={app} />
            <span className="grid min-w-0 flex-1 leading-tight">
              <span className="truncate text-base font-semibold">{current.label}</span>
              <span className="truncate text-xs text-muted-foreground">{describe(app)}</span>
            </span>
            <span aria-hidden className="flex shrink-0 flex-col">
              <Icon name="angle-up" className="-mb-1 size-3" />
              <Icon name="angle-down" className="size-3" />
            </span>
          </SidebarMenuButton>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={collapsed ? 'right' : 'bottom'}
        align="start"
        sideOffset={collapsed ? 8 : 4}
        className={collapsed ? undefined : 'min-w-(--radix-dropdown-menu-trigger-width)'}
      >
        {apps.map((item) => (
          <DropdownMenuItem key={item.key} asChild>
            <Link
              to={item.to}
              aria-label={`${item.label}: ${describe(item.key)}`}
              aria-current={item.key === app ? 'true' : undefined}
              className="cursor-pointer text-foreground no-underline"
            >
              <AppTile app={item.key} />
              <span className="grid min-w-0 leading-tight">
                <span className="truncate font-semibold">{item.label}</span>
                <span className="truncate text-xs text-muted-foreground">{describe(item.key)}</span>
              </span>
              {item.key === app && <Icon name="check" className="ml-auto" />}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Página de quem está no console, fora do menu: abre pela conta, no pé dele. */
const PROFILE: Pick<AdminNavItem, 'to' | 'label' | 'children'> = {
  to: '/superadmin/profile',
  label: 'Meu perfil',
};

function useTheme() {
  return useSyncExternalStore(subscribeAppTheme, getAppTheme, () => 'light' as const);
}

/** Conta, no pé do menu: a foto, o nome e o e-mail; o menu abre ao lado e, na gaveta do celular, para cima. */
function AccountMenu({ onSignOut }: { onSignOut: () => void }) {
  const me = useMe();
  const navigate = useNavigate();
  const theme = useTheme();
  const { isMobile } = useSidebar();
  const photo = useMyPhoto(me.user.hasPhoto);
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          size="lg"
          aria-label={me.user.name}
          className="cursor-pointer border-0 bg-transparent"
        >
          <Avatar name={me.user.name || me.user.email} src={photo} decorative className="size-8" />
          <span className="grid min-w-0 flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
            <span className="truncate font-medium">{me.user.name}</span>
            <span className="truncate text-xs">{me.user.email}</span>
          </span>
          <span aria-hidden className="flex shrink-0 flex-col group-data-[collapsible=icon]:hidden">
            <Icon name="angle-up" className="-mb-1 size-3" />
            <Icon name="angle-down" className="size-3" />
          </span>
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={isMobile ? 'top' : 'right'}
        align="end"
        sideOffset={8}
        className="min-w-56 p-1"
      >
        <DropdownMenuLabel className="px-2 py-1.5 font-normal tracking-normal normal-case">
          <span className="block truncate text-sm font-medium text-foreground">{me.user.name}</span>
          <span className="block truncate text-xs font-normal text-muted-foreground">{me.user.email}</span>
        </DropdownMenuLabel>
        {DARK_MODE_ENABLED && (
          <div className="flex items-center justify-between gap-3 px-2 py-1">
            <span className="text-sm text-muted-foreground">Tema</span>
            <div
              role="group"
              aria-label="Tema"
              className="flex gap-0.5 rounded-control-md border border-border p-0.5"
            >
              {(
                [
                  ['light', 'Claro', 'sun'],
                  ['dark', 'Escuro', 'moon'],
                ] as const
              ).map(([value, label, icon]) => (
                <button
                  key={value}
                  type="button"
                  title={label}
                  aria-label={label}
                  aria-pressed={theme === value}
                  onClick={() => setAppTheme(value)}
                  className="grid size-7 cursor-pointer place-items-center rounded-md border-0 bg-transparent text-(--sa-faint) transition-colors hover:text-foreground aria-pressed:bg-(--sa-alpha-2) aria-pressed:text-foreground"
                >
                  <Icon name={icon} size="xs" />
                </button>
              ))}
            </div>
          </div>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => navigate(PROFILE.to)}>
          <Icon name="user" />
          {PROFILE.label}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onSignOut}>
          <Icon name="sign-out" />
          Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Barra fina no topo enquanto a próxima página carrega (fallback do Suspense das rotas). */
function RouteProgress() {
  return (
    <div
      role="progressbar"
      aria-label="Carregando página"
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5"
    >
      <div className="sa-page-progress h-full origin-left bg-primary" />
    </div>
  );
}

export function SuperAdminShell() {
  // Os tokens do console (styles/superadmin.css e superadmin-rhea.css) valem só com o painel montado, inclusive nas
  // gavetas, nos menus e nos avisos, que são renderizados fora deste nó.
  useLayoutEffect(() => {
    document.documentElement.dataset.shell = 'superadmin';
    return () => {
      delete document.documentElement.dataset.shell;
    };
  }, []);
  // Criação e edição abrem em gavetas à direita: os avisos ficam no canto inferior esquerdo, sem cobrir o rodapé da
  // gaveta com o botão principal.
  useToastPosition('bottom-left');
  const [open, setOpen] = useState(readOpen);
  return (
    <SidebarProvider
      open={open}
      onOpenChange={(next) => {
        // Com a CLI aberta, o Ctrl+B é do terminal.
        if (document.documentElement.dataset.odsWorkspace) return;
        setOpen(next);
        writeOpen(next);
      }}
      style={
        {
          '--sidebar-width': '16rem',
          '--sidebar-width-icon': '3rem',
          '--shell-header-h': '4rem',
        } as CSSProperties
      }
      className="min-h-dvh text-foreground"
    >
      {/* Os ícones do console, só nele: o resto do app segue o catálogo (01/01/2027, pedido do dono). */}
      <IconSetProvider value={CONSOLE_ICONS}>
        <SuperAdminLayout />
      </IconSetProvider>
    </SidebarProvider>
  );
}

/** O menu: fixo a partir de 768 px e, no celular, numa gaveta que fecha ao trocar de página. */
function ConsoleSidebar({ app, apps, items }: { app: AdminApp; apps: AppEntry[]; items: AdminNavItem[] }) {
  const signOut = useShellSignOut();
  const { isMobile, openMobile, setOpenMobile } = useSidebar();
  const { pathname, search } = useLocation();
  const close = useRef(setOpenMobile);
  close.current = setOpenMobile;
  useEffect(() => close.current(false), [pathname, search]);
  const content = (
    <aside aria-label="Menu do Console Admin" className="flex h-full min-h-0 w-full flex-col">
      <SidebarHeader>
        <Brand />
        <AppSwitch app={app} apps={apps} />
      </SidebarHeader>
      <SidebarContent className="min-h-0 shrink overflow-x-hidden overflow-y-auto [scrollbar-width:none]">
        <nav aria-label="Destinos do painel">
          <NavList items={items} />
        </nav>
      </SidebarContent>
      <div className="p-2">
        <AccountMenu onSignOut={() => void signOut()} />
      </div>
    </aside>
  );
  if (isMobile)
    return (
      <Sheet open={openMobile} onOpenChange={setOpenMobile}>
        <SheetContent
          side="left"
          data-mobile="true"
          showCloseButton={false}
          className="w-72! bg-sidebar p-0 text-sidebar-foreground"
        >
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">Páginas do Console Admin.</SheetDescription>
          {content}
        </SheetContent>
      </Sheet>
    );
  // Recolhido, o menu tem a largura do espaço reservado para ele (sem os 2 px a mais do componente, que cobriam a borda do
  // painel), e a folga dos lados centraliza os botões de 34 px.
  return (
    <Sidebar
      variant="inset"
      collapsible="icon"
      className="p-0 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))] group-data-[collapsible=icon]:px-[7px]"
    >
      {content}
    </Sidebar>
  );
}

/** Trilha do topo: o app, o destino e a página do submenu; no celular, o app e onde a pessoa está (os nomes se repetem). */
function Trail({ root, items }: { root: AppEntry; items: AdminNavItem[] }) {
  const { pathname, search } = useLocation();
  const item =
    items.find((entry) => isNavItemActive(entry, pathname)) ??
    (pathname.startsWith(PROFILE.to) ? PROFILE : undefined);
  const child = item?.children && activeChild(item.children, pathname, search);
  const steps = [root, ...(item ? [item] : []), ...(child ? [child] : [])];
  return (
    <nav aria-label="Trilha" className="min-w-0 flex-1">
      <ol className="m-0 flex list-none items-center gap-1.5 p-0 text-sm text-muted-foreground">
        {steps.map((step, index) => {
          const last = index === steps.length - 1;
          return (
            <li
              key={`${index}:${step.to}`}
              className={cn('flex min-w-0 items-center gap-1.5', index > 0 && !last && 'max-md:hidden')}
            >
              {index > 0 && <Icon name="angle-right" size="xs" aria-hidden className="shrink-0" />}
              {last ? (
                <span aria-current="page" className="truncate text-foreground">
                  {step.label}
                </span>
              ) : (
                <Link
                  to={step.to}
                  className="truncate text-muted-foreground no-underline transition-colors hover:text-foreground"
                >
                  {step.label}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function SuperAdminLayout() {
  const me = useMe();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const signOut = useShellSignOut();
  const [commandOpen, setCommandOpen] = useState(false);
  const app = adminAppOf(pathname);
  const ods = useOdsConnection();
  const menus = useMemo(
    () =>
      ADMIN_APPS.map((entry) => {
        const items = visibleNav(me.user, '', me.features, entry.key, ods.data?.modules);
        return { entry: { ...entry, to: items[0]?.to ?? entry.to }, items };
      }),
    [me.user, me.features, ods.data?.modules],
  );
  const { entry, items } = menus.find((menu) => menu.entry.key === app)!;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Com a CLI aberta, o teclado é do terminal.
      if (document.documentElement.dataset.odsWorkspace) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const canNewOffice =
    hasPlatformArea(me.user, 'CLIENTS') &&
    hasPlatformPermission(me.user.platformRole, 'platform.write', me.user);
  const actions = useMemo<CommandItem[]>(
    () => [
      ...(canNewOffice
        ? [
            {
              id: 'action:new-office',
              label: 'Adicionar escritório',
              hint: 'Orvya',
              icon: <Icon name="plus" />,
              group: 'Ações',
              keywords: 'novo criar cadastrar conta cliente',
              run: () => navigate('/superadmin/accounts?new=office'),
            },
          ]
        : []),
      {
        id: 'action:profile',
        label: PROFILE.label,
        icon: <Icon name="user" />,
        group: 'Ações',
        keywords: 'conta senha',
        run: () => navigate(PROFILE.to),
      },
      {
        id: 'action:logout',
        label: 'Sair',
        icon: <Icon name="sign-out" />,
        group: 'Ações',
        keywords: 'logout encerrar sessão',
        run: () => {
          void signOut();
        },
      },
    ],
    [canNewOffice, navigate, signOut],
  );

  return (
    <>
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <ConsoleSidebar app={app} apps={menus.map((menu) => menu.entry)} items={items} />
      <div data-slot="console-panel" className="relative flex min-w-0 flex-1 flex-col bg-background">
        <header
          data-app-header=""
          data-slot="console-header"
          className="sticky top-0 z-30 flex h-(--shell-header-h) shrink-0 items-center gap-2 bg-background px-4"
        >
          <SidebarTrigger className="-ml-1" />
          <span aria-hidden className="mr-2 h-4 w-px shrink-0 bg-border" />
          <Trail root={entry} items={items} />
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setCommandOpen(true)}
            className="hidden h-8 w-full max-w-72 cursor-pointer items-center gap-2 rounded-2xl border border-transparent bg-(--field) px-2.5 text-sm text-(--sa-faint) transition-colors outline-none hover:text-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-(--focus-ring) md:flex"
          >
            <Icon name="search" className="shrink-0" />
            <span className="min-w-0 flex-1 truncate text-left">Buscar…</span>
            <Kbd>{COMMAND_SHORTCUT}</Kbd>
          </button>
          <IconButton
            label="Buscar ou ir para"
            aria-haspopup="dialog"
            className="md:hidden"
            onClick={() => setCommandOpen(true)}
          >
            <Icon name="search" />
          </IconButton>
          <OdsNoticesBell />
        </header>
        <main
          id="conteudo"
          tabIndex={-1}
          className="mx-auto w-full max-w-[120rem] min-w-0 flex-1 px-4 pt-1 pb-6 outline-none md:px-6"
        >
          <RecoveryBoundary>
            <Suspense fallback={<RouteProgress />}>
              <Outlet />
            </Suspense>
          </RecoveryBoundary>
        </main>
      </div>

      <SuperAdminCommandBar open={commandOpen} onOpenChange={setCommandOpen} actions={actions} />
    </>
  );
}
