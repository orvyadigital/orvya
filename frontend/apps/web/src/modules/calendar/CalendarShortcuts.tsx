import { useEffect, useRef } from 'react';
import { Modal } from '@orvya/ui';

export type CalendarCommand =
  | 'day'
  | 'week'
  | 'month'
  | 'list'
  | `days-${number}`
  | 'today'
  | 'previous'
  | 'next'
  | 'goto'
  | 'create'
  | 'panel'
  | 'weekends'
  | 'zoom-in'
  | 'zoom-out'
  | 'undo'
  | 'help';

const KEYS: Record<string, CalendarCommand> = {
  d: 'day',
  '1': 'day',
  s: 'week',
  w: 'week',
  '0': 'week',
  m: 'month',
  l: 'list',
  t: 'today',
  j: 'next',
  arrowright: 'next',
  k: 'previous',
  arrowleft: 'previous',
  '.': 'goto',
  c: 'create',
  p: 'panel',
  f: 'weekends',
  '+': 'zoom-in',
  '=': 'zoom-in',
  '-': 'zoom-out',
  '?': 'help',
};

/** Onde as teclas têm outro uso: campos, listas e menus. */
const OWN_KEYS = 'input, textarea, select, [contenteditable="true"], [role="menu"], [role="listbox"]';
/** Com um modal, menu ou painel aberto, as teclas são dele. A janela solta do Orvya IA não bloqueia a página. */
const OPEN_LAYER =
  '[data-overlay-layer], [role="dialog"]:not([data-floating]), [role="alertdialog"], [role="menu"]';

/** Atalhos de uma tecla do calendário. `run` devolve `false` quando o comando não cabe no momento. */
export function useCalendarShortcuts(run: (command: CalendarCommand) => boolean) {
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (event.defaultPrevented || event.altKey || target?.closest(OWN_KEYS)) return;
      const key = event.key.toLowerCase();
      const undo = (event.ctrlKey || event.metaKey) && !event.shiftKey && key === 'z';
      if ((event.ctrlKey || event.metaKey) && !undo) return;
      // No minicalendário, as setas andam pelos dias.
      if (key.startsWith('arrow') && target?.closest('[role="grid"]')) return;
      const command = undo ? 'undo' : /^[2-9]$/.test(key) ? (`days-${Number(key)}` as const) : KEYS[key];
      if (!command || document.querySelector(OPEN_LAYER)) return;
      if (latest.current(command)) event.preventDefault();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}

const HELP: { title: string; rows: [label: string, ...keys: string[]][] }[] = [
  {
    title: 'Visualização',
    rows: [
      ['Dia', 'D'],
      ['De 2 a 9 dias', '2', '9'],
      ['Semana', 'S'],
      ['Mês', 'M'],
      ['Lista', 'L'],
      ['Fins de semana', 'F'],
      ['Painel lateral', 'P'],
      ['Horas maiores ou menores', '+', '-'],
    ],
  },
  {
    title: 'Navegação',
    rows: [
      ['Hoje', 'T'],
      ['Período anterior', 'K', '←'],
      ['Próximo período', 'J', '→'],
      ['Ir para a data', '.'],
    ],
  },
  {
    title: 'Atividades',
    rows: [
      ['Adicionar evento', 'C'],
      ['Desfazer a última mudança de horário', 'Ctrl', 'Z'],
      ['Atalhos do teclado', '?'],
    ],
  },
];

export function CalendarShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Atalhos do teclado" size="narrow">
      <div className="flex flex-col gap-5">
        {HELP.map((group) => (
          <section key={group.title} aria-label={group.title}>
            <h3 className="m-0 mb-2 text-sm font-semibold">{group.title}</h3>
            <dl className="m-0 flex flex-col gap-1.5">
              {group.rows.map(([label, ...keys]) => (
                <div key={label} className="flex items-center justify-between gap-4 text-sm">
                  <dt className="font-normal text-muted-foreground">{label}</dt>
                  <dd className="m-0 flex shrink-0 gap-1">
                    {keys.map((key) => (
                      <kbd
                        key={key}
                        className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-border px-1.5 font-sans text-xs text-muted-foreground"
                      >
                        {key}
                      </kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
