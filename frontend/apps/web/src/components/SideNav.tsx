import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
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
 * Cada página monta a moldura de novo: o grupo aberto de cada menu e a rolagem da lista ficam aqui, até recarregar o app.
 */
const openGroups = new Map<string, string | null>();
const scrolls = new Map<string, number>();

/**
 * Página com menu secundário (02/01/2027, pedido do dono, no método e nas medidas da Intercom: `.side-nav`, em app-rhea.css):
 * dois blocos, o menu, preso, e a página. O
 * cabeçalho da página, de 64 px e preso, traz o botão que recolhe o menu (lembrado neste navegador), o título e as ações
 * (`SettingsActions`). Em tela estreita, o mesmo botão abre o menu numa gaveta.
 */
export function SideNavLayout({
  id,
  menuTitle,
  menu,
  menuAction,
  title,
  header,
  hero,
  children,
}: {
  id: string;
  menuTitle: string;
  menu: ReactNode;
  /** Botão ao lado do título do menu (ex.: a lupa); com o menu recolhido, vai para o cabeçalho da página. */
  menuAction?: ReactNode;
  title: ReactNode;
  /** No lugar do título (ex.: o campo de pesquisa); o título segue para os leitores de tela. */
  header?: ReactNode;
  /** Cabeçalho alto de uma ficha, com o título e as ações dela; rola com a página. */
  hero?: ReactNode;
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
            className="app-block side-nav sticky top-(--side-top) flex h-(--side-height) w-57.5 shrink-0 flex-col overflow-hidden"
          >
            <div className="flex shrink-0 items-center pr-4">
              <h2 className="side-nav-title min-w-0 flex-1">{menuTitle}</h2>
              {menuAction}
            </div>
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
              'flex min-h-16 gap-2 border-b border-dashed border-border bg-background',
              hero ? 'items-start' : 'items-center',
              wide
                ? cn('rounded-t-(--block-radius) px-4', hero ? 'py-5' : 'sticky top-(--side-top) z-20')
                : cn('mb-5 py-2', !hero && 'flex-wrap'),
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
            {hero ?? (
              <>
                <PageTitle
                  className={
                    header ? 'sr-only' : 'm-0 min-w-0 flex-1 truncate text-xl leading-7 font-semibold'
                  }
                >
                  {title}
                </PageTitle>
                {header}
                <div className="ml-auto flex shrink-0 items-center gap-2">
                  {!open && !header && menuAction}
                  <div ref={setActions} className="flex items-center gap-2 empty:hidden" />
                </div>
              </>
            )}
          </header>
          {/* O que a página prende no topo para embaixo do cabeçalho dela. */}
          <div
            className={cn(
              wide && 'mx-auto max-w-[100rem] px-6 py-6',
              wide &&
                (hero
                  ? '[--shell-top-offset:calc(var(--side-top)-var(--shell-header-h))]'
                  : '[--shell-top-offset:calc(var(--side-top)-var(--shell-header-h)+4rem)]'),
            )}
          >
            <SettingsActionsSlot.Provider value={actions}>{children}</SettingsActionsSlot.Provider>
          </div>
        </div>
      </div>
      {!wide && (
        <Sheet open={drawer} onOpenChange={setDrawer}>
          <SheetContent side="left" aria-describedby={undefined} className="side-nav w-72 gap-0 p-0">
            <SheetHeader className="shrink-0 p-0">
              <SheetTitle className="side-nav-title">{menuTitle}</SheetTitle>
            </SheetHeader>
            {menu}
          </SheetContent>
        </Sheet>
      )}
    </>
  );
}

const OpenGroup = createContext<{ open: string | null; setOpen: (group: string | null) => void }>({
  open: null,
  setOpen: () => {},
});

/** A lista do menu, que rola e volta a onde estava ao trocar de página. Só um grupo fica aberto por vez. */
export function SideNavList({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(() => openGroups.get(id) ?? null);
  const change = (group: string | null) => {
    openGroups.set(id, group);
    setOpen(group);
  };
  return (
    <nav
      aria-label={label}
      ref={(node) => {
        if (node) node.scrollTop = scrolls.get(id) ?? 0;
      }}
      onScroll={(event) => scrolls.set(id, event.currentTarget.scrollTop)}
      className="side-nav-list"
    >
      <OpenGroup.Provider value={{ open, setOpen: change }}>{children}</OpenGroup.Provider>
    </nav>
  );
}

/**
 * Grupo que abre os itens no próprio lugar, no desenho do Atende (02/01/2027, pedido do dono): o ícone, o nome e a seta, que gira;
 * embaixo, os itens, presos a uma linha sob o ícone. Começa recolhido, e só o da página aberta abre sozinho. Abrir um recolhe o
 * que estava aberto.
 */
export function SideNavGroup({
  id,
  label,
  icon,
  action,
  current,
  children,
}: {
  id: string;
  label: string;
  icon: ReactNode;
  /** Botão antes da seta (ex.: o "+" que cadastra). */
  action?: ReactNode;
  /** A página aberta é deste grupo. */
  current: boolean;
  /** Cada item num `<li>`. */
  children: ReactNode;
}) {
  const group = useContext(OpenGroup);
  const open = group.open === id;
  useLayoutEffect(() => {
    if (current) group.setOpen(id);
    // Só quando a página entra no grupo: depois disso, a pessoa pode recolhê-lo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, id]);
  const listId = `side-nav-${id}`;
  return (
    <section aria-label={label} className="shrink-0">
      <div className="side-nav-group">
        <button
          type="button"
          className="sidebar-nav-label w-full cursor-pointer"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => group.setOpen(open ? null : id)}
        >
          {icon}
          <span className={cn('min-w-0 flex-1 truncate text-left', !!action && 'pr-7')}>{label}</span>
          <Icon name="angle-down" className="side-nav-chevron" aria-hidden />
        </button>
        {action && <div className="side-nav-action">{action}</div>}
      </div>
      <ul id={listId} aria-label={label} hidden={!open} className="side-nav-nested">
        {children}
      </ul>
    </section>
  );
}

export interface SideNavPin {
  pinned: boolean;
  toggle: () => void;
}

/** Item do menu (app-rhea.css). Dentro de um grupo, sem ícone. Com `pin`, pode ser fixado no menu principal. */
export function SideNavLink({
  to,
  label,
  icon,
  count,
  current,
  pin,
}: {
  to: string;
  label: string;
  icon?: ReactNode;
  /** Quantidade, à direita; mostra também o zero. */
  count?: number;
  current: boolean;
  pin?: SideNavPin;
}) {
  const action = pin?.pinned ? `Desafixar ${label} do menu principal` : `Fixar ${label} no menu principal`;
  return (
    <div className="side-nav-row group/side relative">
      <Link
        to={to}
        aria-current={current ? 'page' : undefined}
        className={cn(
          sidebarNavigationItemClass,
          'no-underline',
          pin && 'group-focus-within/side:pr-8! group-hover/side:pr-8! pointer-coarse:pr-8!',
        )}
      >
        {icon}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {count !== undefined && <span className="side-nav-count">{count.toLocaleString('pt-BR')}</span>}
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
