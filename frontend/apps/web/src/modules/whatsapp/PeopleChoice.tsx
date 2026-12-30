import { useState } from 'react';
import { Icon, useToast } from '@orvya/ui';
import { digits, type Target } from './NewConversationPanel';

/** Pessoas por vez, ao criar um grupo ou adicionar a ele: o mesmo limite do servidor. */
const MAX_PEOPLE = 30;

/** Pessoas escolhidas para um grupo, uma por telefone. */
export function usePeopleChoice() {
  const toast = useToast();
  const [list, setList] = useState<Target[]>([]);
  const toggle = (target: Target) => {
    const key = digits(target.phone);
    if (list.some((p) => digits(p.phone) === key))
      return setList(list.filter((p) => digits(p.phone) !== key));
    if (list.length >= MAX_PEOPLE) return void toast.warning(`Escolha até ${MAX_PEOPLE} pessoas por vez.`);
    setList([...list, target]);
  };
  return { list, toggle, keys: new Set(list.map((p) => digits(p.phone))) };
}

/** As escolhidas, em fichas que saem com um clique. */
export function ChosenPeople({ people }: { people: ReturnType<typeof usePeopleChoice> }) {
  if (!people.list.length) return null;
  return (
    <div
      role="group"
      aria-label="Pessoas escolhidas"
      className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto px-3 pb-2"
    >
      {people.list.map((p) => {
        const name = p.contact?.name ?? p.phone;
        return (
          <button
            key={p.phone}
            type="button"
            className="wa-pill max-w-full"
            aria-label={`Tirar ${name}`}
            onClick={() => people.toggle(p)}
          >
            <span className="min-w-0 truncate">{name}</span>
            <Icon name="times" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
