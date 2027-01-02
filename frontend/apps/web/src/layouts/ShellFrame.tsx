import { useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@orvya/ui/shadcn/sheet';
import { Sidebar, SidebarMenuButton, useSidebar } from '@orvya/ui/shadcn/sidebar';
import { useMe } from '@/lib/auth';
import { useMyPhoto } from '@/lib/myPhoto';
import { DARK_MODE_ENABLED, getAppTheme, setAppTheme, subscribeAppTheme } from '@/lib/theme';
import { useShellSignOut } from './ShellUser';

/*
 * Peças da moldura na `sidebar-08` do shadcn, comuns ao Console admin e ao app dos escritórios (01/01/2027, pedido do
 * dono): o menu lateral, o seletor do topo dele, a conta no pé e a trilha do cabeçalho. O desenho está em
 * styles/rhea.css, e as cores de cada um, em superadmin-rhea.css e app-rhea.css.
 */

/** Menu de 256 px (no app, 208 px), 48 px recolhido, e a barra do topo de 64 px. */
export const SHELL_SIZES = {
  '--sidebar-width': '16rem',
  '--sidebar-width-icon': '3rem',
  '--shell-header-h': '4rem',
} as CSSProperties;

/** Menu aberto ou recolhido, lembrado neste navegador; sem escolha, abre recolhido em telas estreitas. */
export function useMenuOpen(key: string) {
  const [open, setOpen] = useState(() => {
    try {
      const saved = window.localStorage.getItem(key);
      if (saved) return saved !== '1';
    } catch {
      /* armazenamento indisponível: vale só nesta aba */
    }
    return window.innerWidth >= 1024;
  });
  const change = (next: boolean) => {
    setOpen(next);
    try {
      window.localStorage.setItem(key, next ? '0' : '1');
    } catch {
      /* idem */
    }
  };
  return [open, change] as const;
}

/** O menu: fixo a partir de 768 px e, no celular, numa gaveta à esquerda. */
export function ShellMenu({
  description,
  className,
  children,
}: {
  /** O que há na gaveta, para leitores de tela. */
  description: string;
  className?: string;
  children: ReactNode;
}) {
  const { isMobile, openMobile, setOpenMobile } = useSidebar();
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
          <SheetDescription className="sr-only">{description}</SheetDescription>
          {children}
        </SheetContent>
      </Sheet>
    );
  // Recolhido, o menu tem a largura do espaço reservado para ele (sem os 2 px a mais do componente, que cobriam a borda do
  // painel), e a folga dos lados centraliza os botões de 34 px.
  return (
    <Sidebar
      variant="inset"
      collapsible="icon"
      className={cn(
        'p-0 group-data-[collapsible=icon]:w-[calc(var(--sidebar-width-icon)+(--spacing(4)))] group-data-[collapsible=icon]:px-[7px]',
        className,
      )}
    >
      {children}
    </Sidebar>
  );
}

/** Símbolo num quadrado com borda e cantos de 6 px (01/01/2027, pedido do dono). */
export function ShellTile({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden
      data-app-tile=""
      className="flex size-8 shrink-0 items-center justify-center rounded-[6px] border border-border bg-card"
    >
      {children}
    </span>
  );
}

/** As duas setas do que abre uma lista: o seletor do topo e a conta. */
export function SwitchArrows({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('flex shrink-0 flex-col', className)}>
      <Icon name="angle-up" className="-mb-1 size-3" />
      <Icon name="angle-down" className="size-3" />
    </span>
  );
}

export interface TrailStep {
  to: string;
  label: string;
}

/** Trilha do topo, só no console; no celular, só o começo e onde a pessoa está (os nomes se repetem). */
export function ShellTrail({ steps }: { steps: TrailStep[] }) {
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

function useTheme() {
  return useSyncExternalStore(subscribeAppTheme, getAppTheme, () => 'light' as const);
}

/**
 * Conta, no pé do menu: a foto, o nome e o e-mail; o menu abre ao lado e, na gaveta do celular, para cima. Em comum, o
 * tema e o "Sair"; no meio, os itens de cada moldura (`children`).
 */
export function ShellAccountMenu({
  compact,
  children,
}: {
  /** No app (02/01/2027, pedido do dono): uma linha como a dos outros itens do menu, só com o avatar e o nome. */
  compact?: boolean;
  children: ReactNode;
}) {
  const me = useMe();
  const signOut = useShellSignOut();
  const theme = useTheme();
  const { isMobile } = useSidebar();
  const photo = useMyPhoto(me.user.hasPhoto);
  const name = me.user.name || me.user.email;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        {compact ? (
          <SidebarMenuButton
            // O gatilho da lista suspensa trocaria o nome da peça, e com ele o desenho dos itens do menu (rhea.css).
            data-slot="sidebar-menu-button"
            aria-label={me.user.name}
            className="cursor-pointer border-0 bg-transparent group-data-[collapsible=icon]:justify-center"
          >
            <span aria-hidden className="relative -mx-px flex shrink-0">
              <Avatar
                name={name}
                icon={[...name][0]?.toUpperCase()}
                src={photo}
                decorative
                className="size-4.5"
                fallbackClassName="bg-(--identity-neutral-300) text-[10px] leading-none font-medium text-foreground"
              />
              <span className="absolute -right-0.5 -bottom-0.5 size-2 rounded-full border border-background bg-(--identity-account-dot)" />
            </span>
            <span className="min-w-0 truncate font-medium group-data-[collapsible=icon]:hidden">{name}</span>
          </SidebarMenuButton>
        ) : (
          <SidebarMenuButton
            size="lg"
            aria-label={me.user.name}
            className="cursor-pointer border-0 bg-transparent"
          >
            <Avatar name={name} src={photo} decorative className="size-8" />
            <span className="grid min-w-0 flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
              <span className="truncate font-medium">{me.user.name}</span>
              <span className="truncate text-xs">{me.user.email}</span>
            </span>
            <SwitchArrows className="group-data-[collapsible=icon]:hidden" />
          </SidebarMenuButton>
        )}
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
        {children}
        <DropdownMenuItem onSelect={() => void signOut()}>
          <Icon name="sign-out" />
          Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
