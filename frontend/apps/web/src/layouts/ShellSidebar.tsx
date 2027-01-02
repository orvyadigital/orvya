import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { COMPACT_HEADER_LOGO_WIDTH, Counter, HEADER_LOGO_OFFSET, Icon, Logo, LogoSymbol } from '@orvya/ui';
import {
  SidebarContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from '@orvya/ui/shadcn/sidebar';
import { cn } from '@orvya/ui/lib/utils';
import { SHELL_SIZES, ShellMenu, useMenuOpen } from './ShellFrame';

/*
 * Menu lateral do app dos escritórios na moldura do Console admin (01/01/2027, pedido do dono; peças em ShellFrame.tsx):
 * - a partir de 768 px, fixo, de 220 px (01/01/2027, pedido do dono), no cinza do fundo. O botão do cabeçalho, ou Ctrl+B, recolhe aos ícones, e a
 *   escolha fica no navegador; sem escolha, abre recolhido abaixo de 1024 px;
 * - abaixo de 768 px, numa gaveta à esquerda.
 */

/** Menu recolhido ou expandido, lembrado entre recargas. */
const COLLAPSED_KEY = 'orvya.sidebar.collapsed';

/**
 * Moldura do app. `noticeHeight` é a altura do aviso da plataforma, que fica acima de tudo. As páginas usam duas medidas: o
 * que há acima do cabeçalho (`--shell-top-offset`) e abaixo do painel (`--shell-bottom-offset`), que a partir de 768 px
 * incluem os 8 px em volta dele.
 */
export function ShellProvider({
  noticeHeight = '0px',
  children,
}: {
  noticeHeight?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useMenuOpen(COLLAPSED_KEY);
  return (
    <SidebarProvider
      open={open}
      onOpenChange={setOpen}
      style={
        {
          ...SHELL_SIZES,
          '--sidebar-width': '220px',
          // Barra do topo baixa (02/01/2027, pedido do dono): 48 px no celular; no computador, a altura dos botões (app-rhea.css).
          '--shell-header-h': '3rem',
          '--shell-notice-h': noticeHeight,
        } as CSSProperties
      }
      className={cn(
        'min-h-dvh pt-(--shell-notice-h) text-foreground',
        '[--shell-bottom-offset:0px] [--shell-top-offset:var(--shell-notice-h)]',
        'md:[--shell-bottom-offset:0.5rem] md:[--shell-top-offset:calc(var(--shell-notice-h)+0.5rem)]',
      )}
    >
      {children}
    </SidebarProvider>
  );
}

/**
 * Contador em azul claro de um item do menu lateral, à direita do item no menu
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

/** Menu recolhido: dos itens, só o ícone centrado; o nome fica para leitores de tela. */
const ICON_ONLY_ITEMS =
  'group-data-[collapsible=icon]:[&_[data-sidebar=menu-button]>span:not([data-slot=icon],[data-slot=nav-badge])]:sr-only';

/** Navegação lateral com o landmark `nav` nomeado; no celular, fecha ao trocar de página. */
export function ShellSidebar({
  id,
  label,
  more,
  notice,
  account,
  onCustomize,
  children,
}: {
  id: string;
  label: string;
  /** Fica sempre à vista, logo depois da lista que rola (o "Mais"). */
  more?: ReactNode;
  /** Abre a personalização do menu, pelo último item dele. */
  onCustomize?: () => void;
  /** Aviso no fim do menu, visível também no menu recolhido (ex.: teste grátis e assinatura). */
  notice?: ReactNode;
  /** A conta, no pé do menu. */
  account?: ReactNode;
  children: ReactNode;
}) {
  const { setOpenMobile } = useSidebar();
  const { pathname, search } = useLocation();
  const close = useRef(setOpenMobile);
  close.current = setOpenMobile;
  useEffect(() => close.current(false), [pathname, search]);
  return (
    <ShellMenu
      description="Páginas do escritório."
      className="top-(--shell-notice-h)! h-[calc(100svh-var(--shell-notice-h))]!"
    >
      <nav
        id={id}
        aria-label={label}
        // Em tela baixa, com avisos no fim, o menu inteiro rola.
        className="no-scrollbar flex h-full min-h-0 w-full flex-col overflow-x-hidden overflow-y-auto overscroll-contain *:shrink-0"
      >
        <SidebarHeader>
          <Link
            to="/app/workspace"
            data-slot="logo-link"
            aria-label="Orvya — Início"
            className="flex h-9 items-center px-3 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0"
          >
            <span className={cn('flex group-data-[collapsible=icon]:hidden', HEADER_LOGO_OFFSET)}>
              <Logo width={COMPACT_HEADER_LOGO_WIDTH} />
            </span>
            <span className="hidden group-data-[collapsible=icon]:block">
              <LogoSymbol size={24} />
            </span>
          </Link>
        </SidebarHeader>
        <ScrollRegion
          className={cn(
            'no-scrollbar min-h-0 flex-1 shrink! overflow-x-hidden overflow-y-auto overscroll-contain [scroll-padding-block:1.75rem]',
            ICON_ONLY_ITEMS,
          )}
        >
          {children}
        </ScrollRegion>
        {(more || onCustomize) && (
          <div className={cn('flex flex-col gap-0.5 px-2', ICON_ONLY_ITEMS)}>
            {more}
            {onCustomize && (
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    tooltip="Personalizar menu"
                    onClick={onCustomize}
                    className="cursor-pointer border-0"
                  >
                    <Icon name="edit" />
                    <span>Personalizar menu</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            )}
          </div>
        )}
        {notice}
        {account && <div className="p-2">{account}</div>}
      </nav>
    </ShellMenu>
  );
}
