import { useState, type RefObject } from 'react';
import { Popover, SearchBox, Tooltip } from '@orvya/ui';
import { EMOJI_GROUPS } from './emojis';
import { fold } from './format';

/** Emojis da mensagem: escolher põe no lugar do cursor e a lista segue aberta para mais de um. */
export function EmojiPicker({
  anchor,
  open,
  onClose,
  onPick,
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  onPick: (emoji: string) => void;
}) {
  const [q, setQ] = useState('');
  const term = fold(q.trim());
  const groups = EMOJI_GROUPS.map((g) => ({
    ...g,
    items: term ? g.items.filter(([, name]) => fold(name).includes(term)) : g.items,
  })).filter((g) => g.items.length);
  const close = () => {
    setQ('');
    onClose();
  };
  return (
    <Popover anchor={anchor} open={open} onClose={close} label="Emojis" className="w-80 max-w-[90vw] p-2">
      <SearchBox
        value={q}
        onChange={setQ}
        onClear={() => setQ('')}
        inputLabel="Procurar emoji"
        placeholder="Procurar emoji"
        className="w-full"
      />
      <div className="mt-2 max-h-64 overflow-y-auto">
        {groups.map((g) => (
          <section key={g.label} aria-label={g.label}>
            <p className="m-0 px-1 py-1 text-xs text-muted-foreground">{g.label}</p>
            <div className="grid grid-cols-8">
              {g.items.map(([emoji, name]) => (
                <Tooltip key={emoji} content={name}>
                  <button
                    type="button"
                    aria-label={name}
                    className="flex size-9 cursor-pointer items-center justify-center rounded-control-md text-xl hover:bg-action-hover"
                    onClick={() => onPick(emoji)}
                  >
                    {emoji}
                  </button>
                </Tooltip>
              ))}
            </div>
          </section>
        ))}
        {!groups.length && <p className="m-0 p-2 text-sm text-muted-foreground">Nenhum emoji com “{q}”.</p>}
      </div>
    </Popover>
  );
}
