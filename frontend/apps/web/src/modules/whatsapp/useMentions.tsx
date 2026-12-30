import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { Icon, type MarkedInputHandle } from '@orvya/ui';
import type { ConversationDetail } from './api';
import { fold } from './format';
import { mentionables, useGroup } from './groups';
import { LIST_OPTIONS, LIST_PANEL, optionClass } from './listPanel';
import { EVERYONE, findMention, mentionsIn, splitMentions, type Mention } from './mentions';
import { Face } from './NewConversationPanel';
import { composerMarks } from './richText';

const NONE: Mention[] = [];

/** Marcar alguém do grupo: a "@" abre a lista de pessoas sobre a caixa, como no WhatsApp. Fora dos grupos, não faz nada. */
export function useMentions({
  conversation,
  input,
}: {
  conversation: ConversationDetail;
  input: RefObject<MarkedInputHandle | null>;
}) {
  const group = useGroup(conversation.id, !!conversation.isGroup).data;
  const people = group ? mentionables(group.participants) : NONE;
  const all = people.length ? [EVERYONE, ...people] : NONE;
  const listId = useId();
  const optionId = (n: number) => `${listId}-p${n}`;
  const dismissed = useRef<number | null>(null);
  const [at, setAt] = useState<ReturnType<typeof findMention>>(null);
  const [active, setActive] = useState(0);
  // A caixa pede sempre a mesma função: as pessoas chegam por aqui.
  const tokens = useRef<string[]>([]);
  tokens.current = all.map((p) => `@${p.name}`);
  const [marks] = useState(() => (text: string) => {
    const base = composerMarks(text);
    if (!tokens.current.length || !text.includes('@')) return base;
    let from = 0;
    return [
      ...base,
      ...splitMentions(text, tokens.current).flatMap((piece) => {
        const start = from;
        from += piece.text.length;
        return piece.mention ? [{ from: start, to: from, className: 'wa-mention' }] : [];
      }),
    ];
  });

  const term = fold(at?.query ?? '');
  const options = at ? all.filter((p) => fold(p.name).replace(/^~/, '').includes(term)).slice(0, 50) : NONE;
  const open = !!at && options.length > 0;
  const activeIndex = Math.min(active, Math.max(0, options.length - 1));
  useEffect(() => {
    if (open) document.getElementById(`${listId}-p${activeIndex}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, open, listId]);

  const detect = (value: string, caret: number) => {
    const found = all.length ? findMention(value, caret) : null;
    if (!found) dismissed.current = null;
    if (!found || dismissed.current === found.start) return setAt(null);
    if (found.query !== at?.query) setActive(0);
    setAt(found);
  };
  const choose = (person: Mention | undefined) => {
    if (!person || !at) return;
    dismissed.current = at.start;
    setAt(null);
    input.current?.replaceRange(at.start, at.end, `@${person.name} `);
    requestAnimationFrame(() => input.current?.focus());
  };

  /** `true`: a tecla era da lista. */
  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (!open) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp')
      setActive((activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    else if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') choose(options[activeIndex]);
    else if (e.key === 'Escape') {
      dismissed.current = at.start;
      setAt(null);
    } else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };

  return {
    on: open,
    marks,
    detect,
    onKeyDown,
    hide: () => setAt(null),
    /** Quem o texto marca, para o envio. */
    of: (text: string) => (all.length ? mentionsIn(text, all) : undefined),
    aria: {
      'aria-autocomplete': 'list' as const,
      'aria-controls': listId,
      'aria-activedescendant': optionId(activeIndex),
    },
    list: open && (
      <div className={`${LIST_PANEL} inset-x-0`}>
        <ul id={listId} role="listbox" aria-label="Pessoas do grupo" className={LIST_OPTIONS}>
          {options.map((p, n) => (
            <li
              key={p.id}
              id={optionId(n)}
              role="option"
              aria-selected={n === activeIndex}
              className={optionClass(n === activeIndex)}
              // O foco fica no campo de texto: o clique escolhe sem tirá-lo de lá.
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => n !== activeIndex && setActive(n)}
              onClick={() => choose(p)}
            >
              {p.id === EVERYONE.id ? (
                <span className="wa-new-badge">
                  <Icon name="users" aria-hidden />
                </span>
              ) : (
                <Face id={p.id} name={p.name} />
              )}
              <span className="min-w-0 flex-1 truncate text-sm">
                {p.id === EVERYONE.id ? 'Todos do grupo' : p.name}
              </span>
            </li>
          ))}
        </ul>
      </div>
    ),
  };
}
