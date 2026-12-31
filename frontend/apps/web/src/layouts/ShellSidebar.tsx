import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Counter,
  HEADER_LOGO_OFFSET,
  IconButton,
  Icon,
  Logo,
  LogoSymbol,
  Tooltip,
  SIDEBAR_LOGO_WIDTH,
  useOverlayFocus,
  useModalNavigation,
} from '@orvya/ui';
import { MobileMenuButton, MobileNavigation } from './MobileNavigation';
import { ThemeToggle } from '@/components/ThemeToggle';
import { DARK_MODE_ENABLED } from '@/lib/theme';
import { Menu } from '@orvya/ui/icons';
import {
  Sidebar,
  SidebarContent,
  SidebarHeader,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from '@orvya/ui/shadcn/sidebar';
import { closeButtonClass, cn } from '@orvya/ui/lib/utils';

/**
 * Infraestrutura comum dos shells autenticados (escritório e Super Admin) sobre o `Sidebar` do shadcn.
 * - A partir de 1024px (`lg`) o menu é fixo e pode ser recolhido para exibir apenas ícones.
 * - Entre 768px e 1023px ele vira gaveta sobreposta ao conteúdo (abre pelo botão "Abrir menu").
 * - Abaixo de 768px a navegação ocupa a tela abaixo do cabeçalho.
 * A lateral ocupa a altura abaixo dos avisos do topo; no desktop, o cabeçalho começa à sua direita.
 */
const WIDE = '(min-width: 1024px)';
const subscribeWide = (change: () => void) => {
  const media = window.matchMedia?.(WIDE);
  media?.addEventListener('change', change);
  return () => media?.removeEventListener('change', change);
};
const readWide = () => window.matchMedia?.(WIDE).matches ?? true;

export function useShellWide() {
  return useSyncExternalStore(subscribeWide, readWide, () => true);
}

/** Menu recolhido ou expandido no desktop, lembrado entre recargas (o escritório e o Super Admin usam a mesma escolha). */
const COLLAPSED_KEY = 'orvya.sidebar.collapsed';
function readCollapsed() {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}
function writeCollapsed(collapsed: boolean) {
  try {
    window.localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    /* armazenamento indisponível: vale só nesta aba */
  }
}

export function ShellProvider({
  headerHeight,
  topOffset = '0px',
  compact = false,
  children,
}: {
  headerHeight: string;
  topOffset?: string;
  compact?: boolean;
  children: ReactNode;
}) {
  const wide = useShellWide();
  const [drawer, setDrawer] = useState(false);
  const [expanded, setExpanded] = useState(() => !readCollapsed());
  const sidebarExpanded = expanded && !compact;
  return (
    <SidebarProvider
      open={wide ? sidebarExpanded : drawer}
      onOpenChange={(open) => {
        if (wide) {
          setExpanded(open);
          writeCollapsed(!open);
        } else setDrawer(open);
      }}
      style={
        {
          '--sidebar-width': 'var(--size-sidebar-w)',
          '--shell-header-h': headerHeight,
          '--shell-top-offset': topOffset,
          '--shell-sidebar-width':
            wide && !sidebarExpanded ? 'var(--sidebar-width-icon)' : 'var(--sidebar-width)',
        } as CSSProperties
      }
      className="flex-col max-lg:[&_[data-slot=sidebar-gap]]:w-0"
    >
      {children}
    </SidebarProvider>
  );
}

/**
 * Botão do menu no cabeçalho, para a gaveta do tablet e do celular. No desktop o menu é fixo e o botão de recolher e
 * expandir fica no fim do próprio menu.
 */
export function ShellMenuTrigger({ controls }: { controls: string }) {
  const { isMobile, open, openMobile, toggleSidebar } = useSidebar();
  const wide = useShellWide();
  if (wide) return null;
  if (isMobile) return <MobileMenuButton controls={controls} open={openMobile} onClick={toggleSidebar} />;
  return (
    <SidebarTrigger
      className="shrink-0"
      aria-label="Abrir menu"
      aria-controls={controls}
      aria-expanded={open}
    />
  );
}

/**
 * Contador em azul claro de um item do menu lateral, o mesmo no escritório e no Super Admin: à direita do item no menu
 * expandido (desde 08/12/2026; antes, logo depois do rótulo) e, no recuado, um selo sobre o ícone, como o do sino no cabeçalho, em vez de sumir. É o contador sólido
 * (`Counter solid`) em azul claro, o mesmo dos dias do calendário da área de trabalho; o vermelho fica para o sino.
 * `label` completa o nome do item para leitores de tela.
 */
export function ShellNavCount({ count, label = 'a tratar' }: { count?: number; label?: string }) {
  if (!count) return null;
  return (
    <>
      <span data-slot="nav-count" className="ml-auto shrink-0 group-data-[collapsible=icon]:hidden">
        <Counter value={count} tone="neutral" />
        <span className="sr-only"> {label}</span>
      </span>
      <span
        data-slot="nav-badge"
        className="pointer-events-none absolute top-0.5 right-0.5 hidden group-data-[collapsible=icon]:block"
      >
        <Counter value={count} tone="neutral" />
        <span className="sr-only"> {label}</span>
      </span>
    </>
  );
}

/** Lista do menu que rola quando não cabe, com uma seta em cima ou embaixo onde há mais itens (31/12/2026). */
function ScrollRegion({ className, children }: { className: string; children: ReactNode }) {
  const region = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ up: false, down: false });
  const measure = () => {
    const el = region.current;
    if (!el) return;
    const up = el.scrollTop > 1;
    const down = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setMore((now) => (now.up === up && now.down === down ? now : { up, down }));
  };
  useLayoutEffect(() => {
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    for (const el of [region.current, list.current]) if (el) observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Atalho do mouse: no teclado, o foco já leva a lista junto.
  const arrow = (step: -1 | 1) => (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden
      onClick={() => region.current?.scrollBy({ top: step * 160, behavior: 'smooth' })}
      className={cn(
        'absolute inset-x-0 z-20 flex h-6 cursor-pointer items-center justify-center border-0 border-solid border-sidebar-border bg-sidebar p-0 text-muted-foreground hover:text-foreground',
        step < 0 ? 'top-0 border-b' : 'bottom-0 border-t',
      )}
    >
      <Icon name={step < 0 ? 'angle-up' : 'angle-down'} className="size-4!" />
    </button>
  );
  return (
    <div className="relative flex min-h-41 flex-1 shrink! flex-col">
      {more.up && arrow(-1)}
      <SidebarContent ref={region} onScroll={measure} className={className}>
        <div ref={list} className="w-full">
          {children}
        </div>
      </SidebarContent>
      {more.down && arrow(1)}
    </div>
  );
}

/** Navegação lateral com o landmark `nav` nomeado, fechando ao navegar. */
export function ShellSidebar({
  id,
  label,
  className,
  more,
  notice,
  onCustomize,
  children,
}: {
  id: string;
  label: string;
  className?: string;
  /** Fica sempre à vista, logo depois da lista que rola (o "Mais"). */
  more?: ReactNode;
  /** Abre a personalização do menu, pelo lápis no fim dele. */
  onCustomize?: () => void;
  /** Aviso no fim do menu, visível também no menu recuado (ex.: teste grátis e assinatura). */
  notice?: ReactNode;
  children: ReactNode;
}) {
  const { isMobile, open, openMobile, setOpen, setOpenMobile } = useSidebar();
  const wide = useShellWide();
  const drawer = !isMobile && !wide;
  const nav = useRef<HTMLElement>(null);
  const { pathname, search } = useLocation();
  const close = () => {
    if (isMobile) setOpenMobile(false);
    else if (!wide) setOpen(false);
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    closeRef.current();
  }, [pathname, search]);
  const navigation = useModalNavigation({ open: drawer && open });
  useOverlayFocus({ open: navigation.state.active, content: nav, onClose: close, modal: true });
  const content = (
    <>
      {/* Sem respiro acima do primeiro item (desde 09/12/2026; antes, 4 px): o menu começa mais perto da logo. */}
      <ScrollRegion className="no-scrollbar min-h-0 flex-1 shrink! gap-3 overflow-x-hidden overflow-y-auto overscroll-contain px-0 pt-0 pb-2 [scroll-padding-block:1.75rem] group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]>span:not([data-slot=icon],[data-slot=nav-badge])]:sr-only group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]]:mx-auto">
        {children}
      </ScrollRegion>
      {more && (
        <div className="group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]>span:not([data-slot=icon],[data-slot=nav-badge])]:sr-only group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]]:mx-auto">
          {more}
        </div>
      )}
      {isMobile && DARK_MODE_ENABLED && (
        <div className="flex items-center justify-between px-4 py-2 text-sm">
          <span>Modo escuro</span>
          <ThemeToggle />
        </div>
      )}
      {notice}
      {(onCustomize || wide) && (
        // Personalizar à esquerda e recolher à direita; no menu recuado, um embaixo do outro (31/12/2026, pedido do dono).
        <div className="flex items-center justify-between px-2 py-2 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:gap-1 group-data-[collapsible=icon]:px-0">
          {onCustomize && (
            <Tooltip content="Personalizar menu" side={wide && !open ? 'right' : 'top'}>
              <IconButton
                label="Personalizar menu"
                title={undefined}
                className="no-fill rounded-full! hover:bg-sidebar-accent!"
                onClick={onCustomize}
              >
                <Icon name="edit" className="size-4!" />
              </IconButton>
            </Tooltip>
          )}
          {wide && (
            <Tooltip content={open ? 'Recolher menu' : 'Expandir menu'} side={open ? 'top' : 'right'}>
              <SidebarTrigger
                className="ml-auto size-(--control-h-md) shrink-0 rounded-full! group-data-[collapsible=icon]:mx-auto"
                aria-label={open ? 'Recolher menu' : 'Expandir menu'}
                aria-controls={id}
                aria-expanded={open}
              />
            </Tooltip>
          )}
        </div>
      )}
    </>
  );
  if (isMobile)
    return (
      <MobileNavigation sidebar id={id} label={label} open={openMobile} onClose={close}>
        {content}
      </MobileNavigation>
    );
  return (
    <>
      {navigation.state.active && (
        <div aria-hidden className="fixed inset-0 z-40 bg-modal-overlay/40" onMouseDown={close} />
      )}
      <Sidebar
        collapsible={wide ? 'icon' : 'offcanvas'}
        className={cn(
          'top-(--shell-top-offset)! z-50 h-[calc(100svh-var(--shell-top-offset))]! group-data-[side=left]:border-r-0',
          drawer && open && 'shadow-none',
        )}
        inert={drawer && !navigation.state.active}
        style={drawer && open && !navigation.state.active ? { display: 'none' } : undefined}
      >
        <nav
          id={id}
          ref={nav}
          role={drawer ? 'dialog' : undefined}
          aria-modal={drawer && open ? true : undefined}
          data-overlay-layer={navigation.state.active ? '' : undefined}
          aria-label={label}
          tabIndex={-1}
          className={cn(
            'no-scrollbar flex min-h-0 w-full flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain border-sidebar-border outline-none *:shrink-0 md:border-r group-data-[collapsible=icon]:w-full',
            className,
          )}
        >
          {/* Recuado, o topo mantém a altura do expandido e mostra só o símbolo; o botão de recolher fica no fim do menu
              (31/12/2026). A logo fica centrada na faixa do cabeçalho (os 8 px a mais vão embaixo, desde 26/11/2026); o
              deslocamento de 4 px dela (HEADER_LOGO_OFFSET) compensa a perna do "y" e centra o símbolo e as letras. */}
          <SidebarHeader
            className={cn(
              'h-[calc(var(--shell-header-h)+8px)] shrink-0 flex-row items-center justify-between px-4 pt-0 pb-2 md:px-6 lg:pr-2',
              'group-data-[collapsible=icon]:h-[calc(var(--shell-header-h)+8px)] group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:pt-0 group-data-[collapsible=icon]:pb-2',
            )}
          >
            <Link
              to="/app/workspace"
              data-slot="logo-link"
              className={cn(
                'flex min-w-0 items-center',
                HEADER_LOGO_OFFSET,
                'group-data-[collapsible=icon]:translate-y-0',
              )}
              aria-label="Orvya — Início"
            >
              <span className="contents group-data-[collapsible=icon]:hidden">
                <Logo width={SIDEBAR_LOGO_WIDTH} />
              </span>
              <span className="hidden group-data-[collapsible=icon]:block">
                <LogoSymbol size={28} />
              </span>
            </Link>
            {drawer && (
              <IconButton className={closeButtonClass} label="Fechar menu" onClick={close}>
                <Menu className="size-[16px]!" />
              </IconButton>
            )}
          </SidebarHeader>
          {content}
        </nav>
      </Sidebar>
    </>
  );
}
