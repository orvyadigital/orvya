import { useLayoutEffect, useRef, type RefObject } from 'react';
import { Icon, IconButton, type MarkedInputHandle } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import { activeBlock, activeStyles, type BlockStyle, type TextStyle } from './richText';

const KEY = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
const STYLES: { style: TextStyle; label: string; icon: IconName; keys?: string }[] = [
  { style: 'bold', label: 'Negrito', icon: 'bold', keys: 'B' },
  { style: 'italic', label: 'Itálico', icon: 'italic', keys: 'I' },
  { style: 'strike', label: 'Riscado', icon: 'strikethrough', keys: 'Shift+X' },
  { style: 'code', label: 'Código', icon: 'code' },
];
const BLOCKS: { style: BlockStyle; label: string; icon: IconName }[] = [
  { style: 'number', label: 'Lista numerada', icon: 'list-ol' },
  { style: 'bullet', label: 'Lista com marcadores', icon: 'list-ul' },
  { style: 'quote', label: 'Citação', icon: 'quote' },
];

/** Formatação pelo teclado, a mesma do WhatsApp Web. */
export function styleOfKey(e: KeyboardEvent): TextStyle | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const key = e.key.toLowerCase();
  if (e.shiftKey) return key === 'x' ? 'strike' : null;
  return key === 'b' ? 'bold' : key === 'i' ? 'italic' : null;
}

/** Cápsula sobre o texto selecionado. No toque, o lugar dela é do menu de seleção do próprio aparelho. */
export function FormatBar({
  input,
  root,
  text,
  start,
  end,
  onStyle,
  onBlock,
}: {
  input: RefObject<MarkedInputHandle | null>;
  /** Contêiner da caixa, de onde a posição é contada. */
  root: RefObject<HTMLElement | null>;
  text: string;
  start: number;
  end: number;
  onStyle: (style: TextStyle) => void;
  onBlock: (style: BlockStyle) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const styles = activeStyles(text, start, end);
  const block = activeBlock(text, start, end);

  useLayoutEffect(() => {
    const el = bar.current;
    const box = root.current?.getBoundingClientRect();
    const at = input.current?.selectionRect();
    if (!el || !box || !at) return;
    // Com o texto rolado, a seleção pode começar acima do campo.
    const field = root.current!.querySelector('[data-slot="marked-input"]')!.getBoundingClientRect();
    const left = (at.left + at.right) / 2 - box.left - el.offsetWidth / 2;
    el.style.left = `${Math.max(0, Math.min(left, box.width - el.offsetWidth))}px`;
    el.style.top = `${Math.max(at.top, field.top) - box.top - el.offsetHeight - 8}px`;
  }, [input, root, text, start, end]);

  const button = (label: string, icon: IconName, on: boolean, onClick: () => void, keys?: string) => (
    <IconButton
      key={label}
      label={label}
      title={keys ? `${label} (${KEY}${keys})` : label}
      size="icon-xs"
      aria-pressed={on}
      className={cn('no-fill size-7.5', on && 'bg-accent text-accent-foreground')}
      onClick={onClick}
    >
      <Icon name={icon} />
    </IconButton>
  );
  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Formatação"
      className="absolute z-30 flex w-max items-center gap-0.5 rounded-full border border-border bg-popover px-2 py-1 text-popover-foreground shadow-md pointer-coarse:hidden"
      // O clique não tira a seleção do texto.
      onMouseDown={(e) => e.preventDefault()}
    >
      {STYLES.map((s) => button(s.label, s.icon, styles.includes(s.style), () => onStyle(s.style), s.keys))}
      <span aria-hidden className="mx-1 h-4 w-px bg-border" />
      {BLOCKS.map((b) => button(b.label, b.icon, block === b.style, () => onBlock(b.style)))}
    </div>
  );
}
