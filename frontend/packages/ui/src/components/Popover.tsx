import { Icon } from './Icon';
import { LOCKED_LOOK } from './FileSources';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEventHandler,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { Checkbox } from './Form';
import { Popover as PopoverRoot, PopoverAnchor, PopoverContent } from '@orvya/ui/shadcn/popover';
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
import { Button } from '@orvya/ui/shadcn/button';
import { cn } from '@orvya/ui/lib/utils';
import { useFieldControl } from './fieldContext';
import { isLaterLayer, useOverlayFocus } from './overlays';

/**
 * Distância, em px, do começo do botão até o clique, quando a área clicável dele passa da própria caixa (a linha inteira de
 * um dado da atividade): o painel abre junto do clique. No próprio botão e pelo teclado, sem valor, abre junto do botão.
 */
export function clickOffset(event: ReactMouseEvent | undefined, button: HTMLElement | null) {
  if (!event?.detail || !button) return undefined;
  const { left, right } = button.getBoundingClientRect();
  return event.clientX < left || event.clientX > right ? event.clientX - left : undefined;
}

/** Posição do painel a partir de `clickOffset`. Sem o `always`, o Radix o prenderia ao botão. */
const atClick = (offset: number | undefined) =>
  offset === undefined
    ? {}
    : ({ align: 'start', alignOffset: offset, sideOffset: 8, sticky: 'always' } as const);

export interface PopoverProps {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: 'start' | 'end';
  sideOffset?: number;
  /** O valor de `clickOffset`, para abrir junto do clique. */
  clickAt?: number;
  variant?: 'default' | 'filter' | 'search' | 'calendar';
  className?: string;
  matchWidth?: boolean;
  portalContainer?: HTMLElement | null;
  initialFocus?: RefObject<HTMLElement | null>;
  invalid?: boolean;
  role?: string;
  id?: string;
  trapFocus?: boolean;
  label?: string;
}

/** Popovers abrem acima de modais: são sempre disparados a partir da camada superior. */
const LAYER = 'z-50';

const TABBABLE =
  'a[href],button:not(:disabled),input:not(:disabled):not([type="hidden"]),select:not(:disabled),textarea:not(:disabled),[tabindex],[contenteditable="true"]';
const tabbables = (root: Element) =>
  Array.from(root.querySelectorAll<HTMLElement>(TABBABLE)).filter(
    (el) => el.tabIndex >= 0 && !el.closest('[hidden], [inert], [aria-hidden="true"]'),
  );

/** Devolve o foco ao controle da âncora (campo ou botão) depois de fechar por Escape. */
function focusAnchor(anchor: HTMLElement | null) {
  if (!anchor) return;
  const control = anchor.matches('button, input')
    ? anchor
    : anchor.querySelector<HTMLElement>('input, button');
  control?.focus({ preventScroll: true });
}

/** Painel flutuante ancorado (Radix Popover via `anchor`), fecha com clique externo e Esc. */
export function Popover({
  anchor,
  open,
  onClose,
  children,
  align = 'start',
  sideOffset,
  clickAt,
  variant = 'default',
  className,
  matchWidth,
  portalContainer,
  initialFocus,
  invalid,
  role,
  id,
  trapFocus,
  label,
}: PopoverProps) {
  const field = useFieldControl({ invalid });
  const content = useRef<HTMLDivElement | null>(null);
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const setContent = useCallback((element: HTMLDivElement | null) => {
    content.current = element;
    setNode(element);
  }, []);
  // O portal do Radix monta o conteúdo depois do primeiro commit: o ciclo de foco espera o nó existir.
  useOverlayFocus({ open: open && !!trapFocus && !!node, content, onClose, lockScroll: false });

  useEffect(() => {
    if (!open) return;
    // Fecha no mousedown externo (contrato anterior): a âncora e camadas abertas depois desta não contam.
    const onDoc = (e: MouseEvent) => {
      const target = e.target as Node;
      const element = content.current;
      if (!element || element.contains(target) || anchor.current?.contains(target)) return;
      if (isLaterLayer(element, target)) return;
      closeRef.current();
    };
    // Sem `trapFocus` o foco fica fora do painel (ex.: no campo da âncora dentro de um modal). O FocusScope do
    // popover pausa o da camada de baixo enquanto está aberto, então o Tab nas bordas dessa camada continua
    // circulando por aqui, como no ciclo de foco compartilhado.
    const onTab = (e: KeyboardEvent) => {
      if (trapFocus || e.key !== 'Tab' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const active = document.activeElement as HTMLElement | null;
      const layer = active?.closest<HTMLElement>('[data-overlay-layer]');
      if (!active || !layer || content.current?.contains(active)) return;
      const nodes = tabbables(layer);
      if (!nodes.length) return;
      const edge = e.shiftKey ? nodes[0] : nodes[nodes.length - 1];
      if (active !== edge) return;
      e.preventDefault();
      (e.shiftKey ? nodes[nodes.length - 1] : nodes[0]).focus();
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onTab);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onTab);
    };
  }, [open, anchor, trapFocus]);

  return (
    <PopoverRoot open={open} onOpenChange={(next) => !next && closeRef.current()}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        fieldAnchor={variant === 'search' ? anchor : undefined}
        data-field-invalid={variant === 'search' ? field['aria-invalid'] : undefined}
        portalContainer={portalContainer}
        ref={setContent}
        id={id}
        role={role}
        aria-label={label}
        tabIndex={trapFocus ? -1 : undefined}
        data-popover=""
        data-overlay-layer={open ? '' : undefined}
        side="bottom"
        align={align}
        // Como os dropdowns do Astrea: sem seta, a 4 px do botão ou do campo (o padrão do PopoverContent).
        sideOffset={sideOffset}
        {...atClick(clickAt)}
        collisionPadding={8}
        className={cn(
          LAYER,
          'w-auto min-w-[var(--size-popover-min-w)] max-w-[calc(100vw-var(--space-5))] overflow-auto overscroll-contain p-0',
          // Calendários (com atalhos e horários) cabem inteiros, sem rolagem: só o espaço livre da tela limita a altura, e o
          // painel abre para cima quando não cabe embaixo.
          variant === 'calendar'
            ? 'max-h-(--radix-popover-content-available-height)'
            : 'max-h-[min(var(--size-popover-max-h),70dvh,var(--radix-popover-content-available-height))]',
          matchWidth && 'w-(--radix-popover-trigger-width) min-w-(--radix-popover-trigger-width)',
          className,
          variant === 'search' && '[&>[data-slot=command]]:rounded-[inherit]',
        )}
        // Combobox e listas mantêm o foco no campo; diálogos (`trapFocus`) usam o ciclo de foco compartilhado.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          initialFocus?.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onFocusOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={() => focusAnchor(anchor.current)}
        // O fechamento por clique externo é o mousedown acima (inclui popovers aninhados fora da árvore React).
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        {children}
      </PopoverContent>
    </PopoverRoot>
  );
}

export interface MenuItem {
  label?: ReactNode;
  icon?: ReactNode;
  onClick?: () => void;
  href?: string;
  disabled?: boolean;
  danger?: boolean;
  separator?: boolean;
  group?: string;
  hidden?: boolean;
  /** Aspecto de bloqueado, com o cadeado no fim; o clique continua valendo e leva ao que falta (ex.: conectar a conta). */
  locked?: boolean;
  /** Submenu: o item só o abre, sem ação própria. */
  items?: MenuItem[];
}

const ENABLED_ITEM = '[role="menuitem"]:not([data-disabled])';

/** Itens de um menu, iguais no `Dropdown` e no menu do botão direito. */
const menuItems = (items: MenuItem[]): ReactNode =>
  items
    .filter((i) => !i.hidden)
    // Grupos sem título: o início de cada grupo vira uma divisória simples, só entre grupos (nunca no topo, no fim
    // nem duas seguidas). O nome do grupo fica no rótulo acessível da divisória.
    .filter(
      (i, idx, list) =>
        !(i.separator || i.group) ||
        (idx > 0 && idx < list.length - 1 && !list[idx - 1].separator && !list[idx - 1].group),
    )
    .map((i, idx) =>
      i.separator || i.group ? (
        <DropdownMenuSeparator key={idx} aria-label={i.group} />
      ) : i.items ? (
        <DropdownMenuSub key={idx}>
          <DropdownMenuSubTrigger disabled={i.disabled}>
            {i.icon}
            {i.label}
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent>{menuItems(i.items)}</DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>
      ) : i.href ? (
        <DropdownMenuItem
          key={idx}
          asChild
          disabled={i.disabled}
          variant={i.danger ? 'destructive' : 'default'}
        >
          <a href={i.disabled ? undefined : i.href} className="text-popover-foreground no-underline">
            {i.icon}
            {i.label}
          </a>
        </DropdownMenuItem>
      ) : (
        <DropdownMenuItem
          key={idx}
          disabled={i.disabled}
          variant={i.danger ? 'destructive' : 'default'}
          className={i.locked ? LOCKED_LOOK : undefined}
          onSelect={() => i.onClick?.()}
        >
          {i.icon}
          {i.label}
          {/* 12 px, menor que o ícone do item (01/01/2027, pedido do dono). */}
          {i.locked && <Icon name="lock" aria-label="Bloqueado" className="ml-auto size-3!" />}
        </DropdownMenuItem>
      ),
    );

/** Onde o botão direito continua sendo o do navegador (colar, corrigir texto). */
const TEXT_FIELD = 'input:not([type="checkbox"]), textarea, select, [contenteditable="true"]';

/**
 * Menu do botão direito sobre uma linha (23/12/2026, pedido do dono): as ações do registro clicado, no ponto do clique. Só
 * entram as cabíveis (as ocultas e as desabilitadas ficam de fora); sem nenhuma, vale o menu do navegador, que também abre
 * com Shift + botão direito. `menu` vai uma vez na tela; `openKey` é a linha com o menu aberto.
 */
export function useContextMenu() {
  const [state, setState] = useState<{
    x: number;
    y: number;
    items: MenuItem[];
    key: string;
    n: number;
  } | null>(null);
  const open = (event: ReactMouseEvent<HTMLElement>, key: string, items: () => MenuItem[]) => {
    const target = event.target as Element;
    // Menus e diálogos abertos pela linha ficam em portal, mas os eventos deles também chegam aqui.
    if (event.shiftKey || !event.currentTarget.contains(target) || target.closest(TEXT_FIELD)) return;
    const usable = items().filter((item) => !item.hidden && !item.disabled);
    if (!usable.some((item) => item.label)) return;
    event.preventDefault();
    const { clientX: x, clientY: y } = event;
    setState((current) => ({ x, y, items: usable, key, n: (current?.n ?? 0) + 1 }));
  };
  return {
    open,
    openKey: state?.key,
    menu: state && (
      <PointMenu key={state.n} x={state.x} y={state.y} items={state.items} onClose={() => setState(null)} />
    ),
  };
}

function PointMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}) {
  const [menu, setMenu] = useState<HTMLDivElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // O ponto do clique não acompanha a página: rolar fora do menu o fecha.
  useEffect(() => {
    const onScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !menu?.contains(event.target)) close.current();
    };
    window.addEventListener('scroll', onScroll, true);
    return () => window.removeEventListener('scroll', onScroll, true);
  }, [menu]);
  return (
    <DropdownMenu open onOpenChange={(open) => !open && onClose()} modal={false}>
      {createPortal(
        <DropdownMenuTrigger asChild>
          <span
            aria-hidden
            tabIndex={-1}
            className="pointer-events-none fixed size-0"
            style={{ left: x, top: y }}
          />
        </DropdownMenuTrigger>,
        document.body,
      )}
      <DropdownMenuContent
        ref={setMenu}
        align="start"
        sideOffset={2}
        alignOffset={2}
        collisionPadding={8}
        aria-label="Ações do item"
        className={cn(LAYER, 'max-w-[calc(100vw-var(--space-5))]')}
        // O gatilho é só um ponto na tela: o foco não volta para ele.
        onCloseAutoFocus={(event) => event.preventDefault()}
        onContextMenu={(event) => event.preventDefault()}
      >
        {menuItems(items)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Menu suspenso (doc 02 §4.7) sobre o DropdownMenu do shadcn. `trigger` recebe props para abrir/fechar. */
export function Dropdown({
  trigger,
  items,
  align = 'start',
  className,
}: {
  trigger: (p: {
    ref: RefObject<HTMLButtonElement | null>;
    onClick: (event?: ReactMouseEvent<HTMLElement>) => void;
    onKeyDown: KeyboardEventHandler<HTMLButtonElement>;
    'aria-expanded': boolean;
    'aria-haspopup': 'menu';
  }) => ReactNode;
  items: MenuItem[];
  align?: 'start' | 'center' | 'end';
  /** Do painel, para a tela que tem o próprio desenho de menu. */
  className?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [clickAt, setClickAt] = useState<number>();
  const last = useRef(false);
  const [menu, setMenu] = useState<HTMLDivElement | null>(null);
  const close = () => setOpen(false);
  // Ao abrir, foca o primeiro item habilitado (ou o último, quando aberto com ArrowUp), como no legado.
  useEffect(() => {
    if (!open || !menu) return;
    const enabled = menu.querySelectorAll<HTMLElement>(ENABLED_ITEM);
    enabled[last.current ? enabled.length - 1 : 0]?.focus();
  }, [open, menu]);
  const onKeyDown: KeyboardEventHandler<HTMLButtonElement> = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    last.current = e.key === 'ArrowUp';
    setClickAt(undefined);
    setOpen(true);
  };
  return (
    <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
      {/* O clique é tratado por `onClick` (mesmo contrato do legado); o pointerdown do Radix fica desligado. */}
      <DropdownMenuTrigger asChild onPointerDown={(e) => e.preventDefault()}>
        {trigger({
          ref,
          onClick: (event) => {
            last.current = false;
            if (!open) setClickAt(clickOffset(event, ref.current));
            setOpen((v) => !v);
          },
          onKeyDown,
          'aria-expanded': open,
          'aria-haspopup': 'menu',
        })}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        ref={setMenu}
        align={align}
        {...atClick(clickAt)}
        collisionPadding={8}
        className={cn(LAYER, 'max-w-[calc(100vw-var(--space-5))]', className)}
        onCloseAutoFocus={(e) => {
          // A ação do item já levou o foco a outro lugar (ex.: um modal): não o devolve ao gatilho.
          const active = document.activeElement;
          if (active && active !== document.body && !ref.current?.contains(active)) e.preventDefault();
        }}
        onEscapeKeyDown={() => ref.current?.focus({ preventScroll: true })}
        onInteractOutside={(e) => {
          if (ref.current?.contains(e.target as Node)) e.preventDefault();
        }}
        // Navegação síncrona e circular entre itens habilitados (o roving focus do Radix foca num setTimeout).
        onKeyDownCapture={(e) => {
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
          e.preventDefault();
          // O submenu fica em outro lugar da página, mas as teclas dele também passam por aqui.
          const menu = (e.target as Element).closest('[role="menu"]') ?? e.currentTarget;
          const enabled = Array.from(menu.querySelectorAll<HTMLElement>(ENABLED_ITEM));
          if (!enabled.length) return;
          const current = enabled.indexOf(document.activeElement as HTMLElement);
          const index =
            e.key === 'Home'
              ? 0
              : e.key === 'End'
                ? enabled.length - 1
                : (current + (e.key === 'ArrowDown' ? 1 : -1) + enabled.length) % enabled.length;
          enabled[index].focus();
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Tab') return;
          close();
          ref.current?.focus({ preventScroll: true });
        }}
      >
        {menuItems(items)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Grupo de caixas com título, do filtro de seleção múltipla (`MultiSelectFilter`) e do "Colunas": o título com "Limpar"
 * quando há algo marcado e a lista inteira, sem rolagem própria. `empty` é o texto quando não há opções a mostrar.
 */
export function FilterCheckboxGroup({
  title,
  options,
  selected,
  onChange,
  empty,
}: {
  title: string;
  options: { value: string; label: string; disabled?: boolean }[];
  selected: string[];
  onChange: (next: string[]) => void;
  empty?: ReactNode;
}) {
  return (
    <FilterSection
      title={title}
      action={
        selected.length ? (
          <Button type="button" variant="link" size="sm" onClick={() => onChange([])}>
            Limpar
          </Button>
        ) : undefined
      }
    >
      <div role="group" aria-label={title} className="flex flex-col gap-2">
        {options.map((option) => (
          <Checkbox
            key={option.value}
            label={option.label}
            disabled={option.disabled}
            checked={selected.includes(option.value)}
            onCheckedChange={(checked) =>
              onChange(
                checked === true
                  ? [...selected, option.value]
                  : selected.filter((item) => item !== option.value),
              )
            }
          />
        ))}
        {!options.length && empty && <span className="text-sm text-muted-foreground">{empty}</span>}
      </div>
    </FilterSection>
  );
}

function FilterSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2 text-sm font-medium text-foreground">
        <span>{title}</span>
        {action}
      </div>
      {children}
    </div>
  );
}
