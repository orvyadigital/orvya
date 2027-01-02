import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Icon, IconButton, PageTitle } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@orvya/ui/shadcn/sheet';
import { sidebarNavigationItemClass } from '@orvya/ui/shadcn/sidebar';
import { PinIcon } from '@/components/PinIcon';
import { SettingsActionsSlot } from '@/components/SettingsSection';
import { useStoredFlag } from '@/lib/storedFlag';
import { useMediaQuery } from '@/modules/matters/useMediaQuery';

/** A partir daqui o menu cabe ao lado da página; abaixo, ele abre numa gaveta. */
const WIDE = '(min-width: 1024px)';

/**
 * Cada página monta a moldura de novo: os grupos que a pessoa abriu e a rolagem da lista ficam aqui, até recarregar o app.
 */
const openGroups = new Map<string, boolean>();
const scrolls = new Map<string, number>();

/**
 * Página com menu secundário (02/01/2027, pedido do dono, no método da Intercom): dois blocos, o menu, preso, e a página. O
 * cabeçalho da página, de 64 px e preso, traz o botão que recolhe o menu (lembrado neste navegador), o título e as ações
 * (`SettingsActions`). Em tela estreita, o mesmo botão abre o menu numa gaveta.
 */
export function SideNavLayout({
  id,
  menuTitle,
  menu,
  title,
  children,
}: {
  id: string;
  menuTitle: string;
  menu: ReactNode;
  title: ReactNode;
  children: ReactNode;
}) {
  const wide = useMediaQuery(WIDE);
  const [shown, setShown] = useStoredFlag(`orvya.side-nav.${id}`, true);
  const [drawer, setDrawer] = useState(false);
  const [actions, setActions] = useState<HTMLElement | null>(null);
  const { key } = useLocation();
  useEffect(() => setDrawer(false), [key, wide]);
  const open = wide && shown;
  // O conteúdo fica no mesmo lugar da árvore nas duas larguras: girar o tablet não apaga o que a pessoa preenchia.
  return (
    <>
      <div
        data-blocks={wide || undefined}
        className={cn(
          wide &&
            'flex items-start gap-2 [--side-top:calc(var(--shell-header-h)+var(--shell-top-offset))] [--side-height:calc(100dvh-var(--side-top)-var(--shell-bottom-offset,0px))]',
        )}
      >
        {open && (
          <div
            key="menu"
            className="app-block sticky top-(--side-top) flex h-(--side-height) w-55 shrink-0 flex-col px-2 pb-2"
          >
            <h2 className="m-0 flex h-16 shrink-0 items-center px-2.5 text-xl leading-7 font-semibold">
              {menuTitle}
            </h2>
            {menu}
          </div>
        )}
        <div
          key="content"
          data-scrolls={wide || undefined}
          className={cn('min-w-0 flex-1', wide && 'app-block min-h-(--side-height)')}
        >
          <header
            className={cn(
              'flex min-h-16 items-center gap-2 border-b border-dashed border-border bg-background',
              wide ? 'sticky top-(--side-top) z-20 rounded-t-(--block-radius) px-4' : 'mb-5 flex-wrap py-2',
            )}
          >
            <IconButton
              label={open ? 'Recolher o menu' : 'Mostrar o menu'}
              variant="ghost"
              className="no-fill shrink-0"
              aria-expanded={wide ? open : drawer}
              onClick={() => (wide ? setShown(!shown) : setDrawer(true))}
            >
              <Icon name="sidebar" />
            </IconButton>
            <PageTitle className="m-0 min-w-0 flex-1 truncate text-xl leading-7 font-semibold">
              {title}
            </PageTitle>
            <div ref={setActions} className="ml-auto flex shrink-0 items-center gap-2 empty:hidden" />
          </header>
          {/* O que a página prende no topo para embaixo do cabeçalho dela. */}
          <div
            className={cn(
              wide &&
                'mx-auto max-w-[100rem] px-6 py-6 [--shell-top-offset:calc(var(--side-top)-var(--shell-header-h)+4rem)]',
            )}
          >
            <SettingsActionsSlot.Provider value={actions}>{children}</SettingsActionsSlot.Provider>
          </div>
        </div>
      </div>
      {!wide && (
        <Sheet open={drawer} onOpenChange={setDrawer}>
          <SheetContent side="left" aria-describedby={undefined} className="w-72 gap-0 px-2 pb-2">
            <SheetHeader className="flex h-16 shrink-0 justify-center px-2.5 py-0">
              <SheetTitle className="text-xl leading-7 font-semibold">{menuTitle}</SheetTitle>
            </SheetHeader>
            {menu}
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}

/** A lista do menu, que rola e volta a onde estava ao trocar de página. */
export function SideNavList({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <nav
      aria-label={label}
      ref={(node) => {
        if (node) node.scrollTop = scrolls.get(id) ?? 0;
      }}
      onScroll={(event) => scrolls.set(id, event.currentTarget.scrollTop)}
      className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto"
    >
      {children}
    </nav>
  );
}

/** Grupo que abre os itens no próprio lugar; o da página aberta começa aberto. */
export function SideNavGroup({
  id,
  label,
  current,
  children,
}: {
  id: string;
  label: string;
  /** A página aberta é deste grupo. */
  current: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(() => current || (openGroups.get(id) ?? false));
  useEffect(() => {
    if (current) setOpen(true);
  }, [current]);
  const listId = `side-nav-${id}`;
  return (
    <section aria-label={label} className="shrink-0 pt-1">
      <button
        type="button"
        className="sidebar-nav-label w-full cursor-pointer justify-between"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => {
          openGroups.set(id, !open);
          setOpen(!open);
        }}
      >
        <span className="min-w-0 truncate">{label}</span>
        <Icon name={open ? 'angle-down' : 'angle-right'} className="size-4 shrink-0" aria-hidden />
      </button>
      <ul
        id={listId}
        aria-label={label}
        hidden={!open}
        className={cn('m-0 list-none p-0', open && 'flex flex-col gap-0.5')}
      >
        {children}
      </ul>
    </section>
  );
}

export interface SideNavPin {
  pinned: boolean;
  toggle: () => void;
}

/** Item do menu, no desenho dos itens do menu principal (app-rhea.css). Com `pin`, pode ser fixado nele. */
export function SideNavLink({
  to,
  label,
  icon,
  current,
  pin,
}: {
  to: string;
  label: string;
  icon: ReactNode;
  current: boolean;
  pin?: SideNavPin;
}) {
  const action = pin?.pinned ? `Desafixar ${label} do menu principal` : `Fixar ${label} no menu principal`;
  return (
    <div className="group/side relative">
      <Link
        to={to}
        aria-current={current ? 'page' : undefined}
        className={cn(
          sidebarNavigationItemClass,
          'no-underline',
          pin && 'group-focus-within/side:pr-8! group-hover/side:pr-8! pointer-coarse:pr-8!',
          !current && 'group-hover/side:bg-sidebar-accent!',
        )}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate">{label}</span>
      </Link>
      {pin && (
        <button
          type="button"
          aria-label={action}
          aria-pressed={pin.pinned}
          title={action}
          onClick={pin.toggle}
          className="absolute top-1/2 right-1.5 grid size-5 -translate-y-1/2 cursor-pointer place-items-center rounded-md border-0 bg-transparent p-0 text-sidebar-foreground opacity-0 outline-none group-hover/side:opacity-100 after:absolute after:-inset-1 hover:text-muted-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-sidebar-ring pointer-coarse:opacity-100"
        >
          <PinIcon pinned={pin.pinned} className="size-4!" />
        </button>
      )}
    </div>
  );
}
