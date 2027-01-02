import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { Icon, IconButton, SYMBOL_PATHS } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import { PinIcon } from '@/components/PinIcon';
import { useInboxCommands } from './InboxCommands';

/** O que a caixa sabe pôr na mensagem ou na nota: um botão na barra, quando fixado, e uma opção
 *  do "Adicionar" ou do "Mais ações", sempre. */
export interface Inserter {
  key: string;
  label: string;
  icon: ReactNode;
  run: () => void;
  disabled?: boolean;
  busy?: boolean;
  /** Painel aberto pelo botão (os emojis). */
  expanded?: boolean;
  /** Falta conectar a conta: o clique leva até lá. */
  locked?: boolean;
  /** Onde o painel se prende: no botão fixado ou, sem ele, no botão da lista. */
  anchor?: RefObject<HTMLSpanElement | null>;
}

/**
 * Desenhos que o catálogo não tem: o marcador (resposta rápida), as barras do som (áudio), as da gravação de voz e o símbolo
 * do Orvya.
 */
const GLYPHS = {
  bookmark: 'M17 3H7c-1.1 0-2 .9-2 2v16l7-3 7 3V5c0-1.1-.9-2-2-2zm0 15-5-2.18L7 18V5h10v13z',
  sound: 'M3 10h2v4H3zM7 6h2v12H7zM11 3h2v18h-2zM15 7h2v10h-2zM19 10h2v4h-2z',
  voice:
    'M2 4C1.45 4 1 4.45 1 5V11C1 11.55 1.45 12 2 12C2.55 12 3 11.55 3 11V5C3 4.45 2.55 4 2 4ZM14 3C13.45 3 13 3.45 13 4V12C13 12.55 13.45 13 14 13C14.55 13 15 12.55 15 12V4C15 3.45 14.55 3 14 3ZM10 5C9.45 5 9 5.45 9 6V10C9 10.55 9.45 11 10 11C10.55 11 11 10.55 11 10V6C11 5.45 10.55 5 10 5ZM6 1C5.45 1 5 1.45 5 2V14C5 14.55 5.45 15 6 15C6.55 15 7 14.55 7 14V2C7 1.45 6.55 1 6 1Z',
  orvya: SYMBOL_PATHS.join(''),
};
const VIEW_BOX: Partial<Record<keyof typeof GLYPHS, string>> = {
  voice: '0 0 16 16',
  orvya: '-228 -217 2595 2600',
};
export const Glyph = ({ name }: { name: keyof typeof GLYPHS }) => (
  <span aria-hidden data-symbol={name} className="app-icon">
    <svg viewBox={VIEW_BOX[name] ?? '0 0 24 24'} fill="currentColor" fillRule="evenodd" focusable="false">
      <path d={GLYPHS[name]} />
    </svg>
  </span>
);

/** Os botões fixados, lembrados neste navegador. */
function usePins(storageKey: string, initial: readonly string[]) {
  const [pins, setPins] = useState<readonly string[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      return Array.isArray(saved) ? saved.filter((x) => typeof x === 'string') : initial;
    } catch {
      return initial;
    }
  });
  const toggle = (key: string) => {
    const next = pins.includes(key) ? pins.filter((x) => x !== key) : [...pins, key];
    setPins(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* Sem armazenamento, a escolha vale até sair da página. */
    }
  };
  return [pins, toggle] as const;
}

/** Lista de um botão da barra. Na linha sob o mouse, o alfinete põe ou tira a opção da barra. */
function InserterMenu({
  label,
  icon,
  items,
  pins,
  onPin,
}: {
  label: string;
  icon: IconName;
  items: Inserter[];
  pins: readonly string[];
  onPin: (key: string) => void;
}) {
  /** A opção escolhida corre depois de o menu sair: o foco é do que ela abre. */
  const chosen = useRef<(() => void) | null>(null);
  const loose = items.find((item) => item.anchor && !pins.includes(item.key));
  if (!items.length) return null;
  return (
    <span ref={loose?.anchor} className="inline-flex">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <IconButton label={label} size="icon-xs" className="no-fill wa-mini-button">
            <Icon name={icon} />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side="top"
          collisionPadding={8}
          className="wa-attach wa-inserters"
          onCloseAutoFocus={(e) => {
            const run = chosen.current;
            chosen.current = null;
            if (!run) return;
            e.preventDefault();
            run();
          }}
        >
          {items.map((item) => {
            const on = pins.includes(item.key);
            const pinLabel = on ? `Tirar ${item.label} da barra` : `Fixar ${item.label} na barra`;
            return (
              <DropdownMenuItem
                key={item.key}
                aria-label={item.label}
                aria-description={`${on ? 'Fixado na barra' : 'Fora da barra'}. A seta para a direita muda.`}
                disabled={item.disabled}
                onSelect={() => {
                  chosen.current = item.run;
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'ArrowRight') return;
                  e.preventDefault();
                  onPin(item.key);
                }}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.locked && <Icon name="lock" aria-label="Bloqueado" className="size-3!" />}
                {/* O clique no alfinete não escolhe a opção nem fecha o menu. */}
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={pinLabel}
                  title={pinLabel}
                  aria-pressed={on}
                  className="wa-pin-toggle"
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onPin(item.key);
                  }}
                >
                  <PinIcon pinned={on} />
                </button>
              </DropdownMenuItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}

/**
 * Ferramentas da caixa: primeiro o + ("Adicionar"), com o que vai anexado; depois, os botões fixados e, por último, o "…" ("Mais
 * ações"), com os comandos (Ctrl+K) e o resto.
 */
export function Inserters({
  box,
  add = [],
  more,
  pinned,
}: {
  /** A caixa a que os fixados pertencem. */
  box: 'reply' | 'note';
  /** Anexos; sem nenhum (a nota interna), o + não aparece. */
  add?: Inserter[];
  more: Inserter[];
  /** Fixados enquanto a pessoa não escolher. */
  pinned: readonly string[];
}) {
  const commands = useInboxCommands();
  const [pins, toggle] = usePins(`orvya.whatsapp.pins.${box}`, pinned);
  const actions: Inserter[] = [
    { key: 'commands', label: 'Comandos', icon: <Icon name="bolt" />, run: commands.open },
    ...more,
  ];
  return (
    <>
      <InserterMenu label="Adicionar" icon="plus" items={add} pins={pins} onPin={toggle} />
      {[...add, ...actions]
        .filter((item) => pins.includes(item.key))
        .map((item) => (
          <span key={item.key} ref={item.anchor} className="inline-flex">
            <IconButton
              label={item.label}
              size="icon-xs"
              className="no-fill wa-mini-button"
              disabled={item.disabled}
              aria-busy={item.busy || undefined}
              aria-expanded={item.expanded}
              onClick={item.run}
            >
              {item.icon}
            </IconButton>
          </span>
        ))}
      <InserterMenu label="Mais ações" icon="ellipsis-h" items={actions} pins={pins} onPin={toggle} />
    </>
  );
}
