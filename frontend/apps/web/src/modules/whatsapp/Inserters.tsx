import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { Icon, IconButton } from '@orvya/ui';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import { PinIcon } from '@/components/PinIcon';
import { useInboxCommands } from './InboxCommands';

/** O que a caixa sabe pôr na mensagem ou na nota: um botão na barra, quando fixado, e uma opção do "Mais opções", sempre. */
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
  /** Onde o painel se prende: no botão fixado ou, sem ele, no "Mais opções". */
  anchor?: RefObject<HTMLSpanElement | null>;
}

/** Desenhos que o catálogo não tem: o marcador (resposta rápida) e as barras do som (áudio). */
const GLYPHS = {
  bookmark: 'M7 3h10a2 2 0 0 1 2 2v16l-7-3-7 3V5a2 2 0 0 1 2-2z',
  sound: 'M3 10h2v4H3zM7 6h2v12H7zM11 3h2v18h-2zM15 7h2v10h-2zM19 10h2v4h-2z',
};
export const Glyph = ({ name }: { name: keyof typeof GLYPHS }) => (
  <span aria-hidden className="app-icon">
    <svg viewBox="0 0 24 24" fill="currentColor" focusable="false">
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

/**
 * Ferramentas da caixa: o raio abre os comandos (Ctrl+K); depois da linha fina, os botões fixados e o "Mais opções", que aparece
 * com o mouse ou o foco na caixa. Nele, o alfinete põe ou tira cada um da barra.
 */
export function Inserters({
  box,
  items,
  pinned,
}: {
  /** A caixa a que os fixados pertencem. */
  box: 'reply' | 'note';
  items: Inserter[];
  /** Fixados enquanto a pessoa não escolher. */
  pinned: readonly string[];
}) {
  const commands = useInboxCommands();
  const [pins, toggle] = usePins(`orvya.whatsapp.pins.${box}`, pinned);
  /** A opção escolhida corre depois de o menu sair: o foco é do que ela abre. */
  const chosen = useRef<(() => void) | null>(null);
  const loose = items.find((item) => item.anchor && !pins.includes(item.key));
  return (
    <>
      <IconButton
        label="Comandos"
        title="Comandos (Ctrl+K)"
        size="icon-xs"
        className="no-fill wa-mini-button"
        onClick={commands.open}
      >
        <Icon name="bolt" />
      </IconButton>
      <span aria-hidden className="wa-tools-line" />
      {items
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
      <span ref={loose?.anchor} className="wa-more inline-flex" data-open={loose?.expanded || undefined}>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <IconButton label="Mais opções" size="icon-xs" className="no-fill wa-mini-button">
              <Icon name="ellipsis-h" />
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
                    toggle(item.key);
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
                      toggle(item.key);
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
    </>
  );
}
