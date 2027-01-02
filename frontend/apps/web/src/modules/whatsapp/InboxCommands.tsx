import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Icon, useToast } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { Dialog, DialogContent, DialogTitle } from '@orvya/ui/shadcn/dialog';
import { api, errorMessage } from '@/lib/api';
import { useMe, usePerms } from '@/lib/auth';
import { keys, usePeople, type Conversation, type ConversationDetail, type Summary } from './api';
import { fold } from './format';
import { BOXES, view, type ListState } from './inbox';
import { parseSnooze, snoozeOptions, snoozeTime } from './snooze';

export type ConversationPatch = {
  assignedToId?: string | null;
  status?: 'OPEN' | 'CLOSED';
  contactId?: string | null;
  matterId?: string | null;
  ai?: boolean;
  priority?: boolean;
  snoozedUntil?: string | null;
};

/** O que a conversa aberta sabe fazer, para os comandos e os atalhos. */
export interface OpenedConversation {
  conversation: ConversationDetail;
  reply: () => void;
  note: () => void;
  lists: () => void;
  details: () => void;
  records: () => void;
}

interface Commands {
  /** Lista de comandos (Ctrl+K). */
  open: () => void;
  assign: (targets: Conversation[], done?: () => void) => void;
  snooze: (targets: Conversation[], done?: () => void) => void;
  /** Muda uma ou várias conversas e avisa o que foi feito. */
  change: (targets: Conversation[], patch: ConversationPatch, done?: () => void) => void;
  changing: boolean;
  opened: RefObject<OpenedConversation | null>;
}

const none = () => undefined;
const Context = createContext<Commands>({
  open: none,
  assign: none,
  snooze: none,
  change: none,
  changing: false,
  opened: { current: null },
});
export const useInboxCommands = () => useContext(Context);

/** Conversas por vez numa ação em lote. */
const AT_ONCE = 5;

function doneText(
  targets: Conversation[],
  patch: ConversationPatch,
  people: Summary['people'],
): string | null {
  const many = targets.length > 1;
  const subject = many ? `${targets.length} conversas` : 'Conversa';
  const end = many ? 's' : '';
  if (patch.status) return `${subject} ${patch.status === 'CLOSED' ? 'fechada' : 'reaberta'}${end}.`;
  if (patch.snoozedUntil) return `${subject} adiada${end} para ${snoozeTime(patch.snoozedUntil)}.`;
  if (patch.snoozedUntil === null) return `${subject} de volta à caixa.`;
  if (patch.assignedToId === null) return `${subject} sem responsável.`;
  if (patch.assignedToId) {
    const name = people?.find((p) => p.id === patch.assignedToId)?.name;
    return name ? `${subject} com ${name}.` : `${subject} com novo responsável.`;
  }
  return null;
}

type Dialogs =
  { kind: 'commands' } | { kind: 'assign' | 'snooze'; targets: Conversation[]; done?: () => void };

/** Comandos da caixa de entrada: a lista do Ctrl+K, atribuir, adiar e os atalhos de uma tecla. */
export function InboxCommandsProvider({
  summary,
  go,
  onNew,
  children,
}: {
  summary: Summary;
  go: (patch: Partial<ListState>) => void;
  /** Ausente sem permissão ou sem número que envie. */
  onNew?: () => void;
  children: ReactNode;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const perms = usePerms();
  const canEdit = !perms.readOnly && perms.can('records.create');
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  const opened = useRef<OpenedConversation | null>(null);

  const mutation = useMutation({
    mutationFn: async ({ targets, patch }: { targets: Conversation[]; patch: ConversationPatch }) => {
      const failed: unknown[] = [];
      for (let n = 0; n < targets.length; n += AT_ONCE)
        await Promise.all(
          targets.slice(n, n + AT_ONCE).map(async (c) => {
            try {
              const detail = await api.patch<ConversationDetail>(`/whatsapp/conversations/${c.id}`, patch);
              qc.setQueryData(keys.detail(c.id), detail);
              void qc.invalidateQueries({ queryKey: keys.events(c.id) });
            } catch (e) {
              failed.push(e);
            }
          }),
        );
      return failed;
    },
    onSuccess: (failed, { targets, patch }) => {
      if (failed.length) {
        const reason = errorMessage(failed[0]);
        toast.error(
          targets.length > 1 ? `${failed.length} de ${targets.length} não mudaram. ${reason}` : reason,
        );
        return;
      }
      const text = doneText(targets, patch, summary.people);
      if (text) toast.success(text);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: keys.lists });
      void qc.invalidateQueries({ queryKey: keys.summary });
    },
  });
  const { mutate, isPending } = mutation;

  const commands = useMemo<Commands>(
    () => ({
      open: () => setDialog({ kind: 'commands' }),
      assign: (targets, done) => setDialog({ kind: 'assign', targets, done }),
      snooze: (targets, done) => setDialog({ kind: 'snooze', targets, done }),
      change: (targets, patch, done) => mutate({ targets, patch }, { onSettled: done }),
      changing: isPending,
      opened,
    }),
    [mutate, isPending],
  );

  const actions = (): Option[] => {
    const now = opened.current;
    const c = now?.conversation;
    const list: (Option | false | undefined)[] = [
      ...(c && now
        ? [
            canEdit && {
              group: 'Conversa',
              label: 'Responder',
              icon: 'undo' as const,
              key: 'R',
              run: now.reply,
            },
            canEdit && {
              group: 'Conversa',
              label: 'Escrever nota interna',
              icon: 'edit' as const,
              key: 'N',
              run: now.note,
            },
            canEdit && {
              group: 'Conversa',
              label: 'Atribuir',
              icon: 'user-plus' as const,
              key: 'A',
              run: () => commands.assign([c]),
            },
            canEdit &&
              (c.snoozedUntil
                ? {
                    group: 'Conversa',
                    label: 'Trazer de volta agora',
                    icon: 'moon' as const,
                    key: 'Z',
                    run: () => commands.change([c], { snoozedUntil: null }),
                  }
                : {
                    group: 'Conversa',
                    label: 'Adiar',
                    icon: 'moon' as const,
                    key: 'Z',
                    run: () => commands.snooze([c]),
                  }),
            canEdit && {
              group: 'Conversa',
              label: c.status === 'OPEN' ? 'Fechar' : 'Reabrir',
              icon: c.status === 'OPEN' ? ('archive' as const) : ('inbox' as const),
              key: 'C',
              run: () => commands.change([c], { status: c.status === 'OPEN' ? 'CLOSED' : 'OPEN' }),
            },
            canEdit && {
              group: 'Conversa',
              label: c.priority ? 'Tirar a prioridade' : 'Marcar como prioridade',
              icon: 'flag' as const,
              key: 'P',
              run: () => commands.change([c], { priority: !c.priority }),
            },
            canEdit && {
              group: 'Conversa',
              label: 'Etiquetas',
              icon: 'tag' as const,
              key: '#',
              run: now.lists,
            },
            {
              group: 'Conversa',
              label: 'Mostrar ou esconder os dados',
              icon: 'preview-panel' as const,
              key: 'D',
              run: now.details,
            },
            {
              group: 'Conversa',
              label: 'Mostrar ou esconder os registros',
              icon: 'clock' as const,
              run: now.records,
            },
          ]
        : []),
      onNew && { group: 'Criar', label: 'Nova conversa', icon: 'plus', run: onNew },
      ...BOXES.filter((b) => b.value !== 'GROUPS' || summary.groups).map((b) => ({
        group: 'Ir para',
        label: b.label,
        icon: 'inbox' as const,
        run: () => go(view({ box: b.value, status: 'OPEN' })),
      })),
      ...summary.lists.map((t) => ({
        group: 'Ir para',
        label: t.name,
        icon: 'tag' as const,
        run: () => go(view({ tagId: t.id })),
      })),
    ];
    return list.filter((x): x is Option => !!x);
  };
  const shortcuts = useRef(actions);
  shortcuts.current = actions;

  useEffect(() => {
    // Em captura: dentro da caixa de entrada, o Ctrl+K é dos comandos dela, e não da pesquisa do cabeçalho.
    const onPalette = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return;
      if (document.querySelector(LAYER)) return;
      e.preventDefault();
      e.stopPropagation();
      setDialog({ kind: 'commands' });
    };
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || target?.closest(OWN_KEYS)) return;
      if (document.querySelector(LAYER)) return;
      const option =
        e.key === '?'
          ? { run: () => setDialog({ kind: 'commands' }) }
          : shortcuts.current().find((a) => a.key?.toLowerCase() === e.key.toLowerCase());
      if (!option) return;
      e.preventDefault();
      option.run();
    };
    window.addEventListener('keydown', onPalette, true);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onPalette, true);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const close = () => setDialog(null);
  return (
    <Context.Provider value={commands}>
      {children}
      {dialog?.kind === 'commands' && (
        <Palette
          title="Comandos da caixa de entrada"
          placeholder="Procurar um comando ou uma conversa"
          options={(term) => [
            ...match(actions(), term),
            ...(term
              ? [
                  {
                    group: 'Conversas',
                    label: `Procurar “${term}” nas conversas`,
                    icon: 'search' as const,
                    run: () => go({ ...view({}), q: term }),
                  },
                ]
              : []),
          ]}
          onClose={close}
        />
      )}
      {dialog?.kind === 'assign' && (
        <AssignPalette
          targets={dialog.targets}
          summary={summary}
          onChoose={(assignedToId) => commands.change(dialog.targets, { assignedToId }, dialog.done)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'snooze' && (
        <Palette
          title="Adiar a conversa"
          placeholder="2 horas, amanhã 14h, 15/01 às 10h"
          options={(term) => {
            const choose = (date: Date) => () =>
              commands.change(dialog.targets, { snoozedUntil: date.toISOString() }, dialog.done);
            const typed = term ? parseSnooze(term) : null;
            const ready = match(
              snoozeOptions().map((o) => ({
                group: 'Voltar à caixa',
                label: o.label,
                hint: snoozeTime(o.at),
                icon: 'moon' as const,
                run: choose(o.at),
              })),
              term,
            );
            return typed
              ? [{ group: 'Voltar à caixa', label: snoozeTime(typed), icon: 'moon', run: choose(typed) }]
              : ready;
          }}
          empty="Escreva um prazo ou uma data no futuro, em até um ano."
          onClose={close}
        />
      )}
    </Context.Provider>
  );
}

/** Onde as teclas têm outro uso, e as camadas que ficam com todas elas. */
const OWN_KEYS = 'input, textarea, select, [contenteditable="true"], [role="menu"], [role="listbox"]';
const LAYER =
  '[data-overlay-layer], [role="dialog"]:not([data-floating]), [role="alertdialog"], [role="menu"]';

interface Option {
  group: string;
  label: string;
  hint?: string;
  icon?: IconName;
  key?: string;
  run: () => void;
}

const match = (options: Option[], term: string) =>
  term ? options.filter((o) => fold(o.label).includes(fold(term))) : options;

function AssignPalette({
  targets,
  summary,
  onChoose,
  onClose,
}: {
  targets: Conversation[];
  summary: Summary;
  onChoose: (userId: string | null) => void;
  onClose: () => void;
}) {
  const me = useMe().user.id;
  const single = targets.length === 1 ? targets[0]! : null;
  const people = usePeople(single?.id ?? '', !!single);
  // Em lote, ou se a busca falhar, todos que atendem algum número; o servidor recusa quem não atende o daquela conversa.
  const list = people.data ?? (single && !people.isError ? [] : (summary.people ?? []));
  const ordered = [...list.filter((p) => p.id === me), ...list.filter((p) => p.id !== me)];
  return (
    <Palette
      title="Atribuir a"
      placeholder="Procurar uma pessoa"
      empty={single && people.isPending ? 'Carregando…' : undefined}
      options={(term) =>
        match(
          [
            ...ordered.map((p) => ({
              group: 'Pessoas',
              label: p.id === me ? `${p.name} (você)` : p.name,
              hint: single?.assignedTo?.id === p.id ? 'Responsável agora' : undefined,
              icon: 'user' as const,
              run: () => onChoose(p.id),
            })),
            {
              group: 'Pessoas',
              label: 'Sem responsável',
              icon: 'user-slash' as const,
              run: () => onChoose(null),
            },
          ],
          term,
        )
      }
      onClose={onClose}
    />
  );
}

/** A janela de escolha: o campo em cima, as opções por grupo e as teclas no rodapé. */
function Palette({
  title,
  placeholder,
  options: optionsOf,
  empty = 'Nada encontrado.',
  onClose,
}: {
  title: string;
  placeholder: string;
  options: (term: string) => Option[];
  empty?: string;
  onClose: () => void;
}) {
  const [term, setTerm] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const options = optionsOf(term.trim());
  const index = Math.min(active, Math.max(0, options.length - 1));
  useEffect(() => {
    list.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [index]);
  const choose = (option: Option | undefined) => {
    if (!option) return;
    onClose();
    option.run();
  };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step && e.key !== 'Enter') return;
    e.preventDefault();
    if (!step) return choose(options[index]);
    if (options.length) setActive((index + step + options.length) % options.length);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="wa-palette">
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <input
          autoFocus
          type="text"
          role="combobox"
          aria-expanded
          aria-controls="wa-palette-list"
          aria-activedescendant={options.length ? `wa-option-${index}` : undefined}
          aria-label={title}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          value={term}
          onChange={(e) => {
            setTerm(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          className="wa-palette-input"
        />
        <div ref={list} id="wa-palette-list" role="listbox" aria-label={title} className="wa-palette-list">
          {options.map((option, n) => (
            <div key={`${option.group}:${option.label}:${n}`} role="presentation">
              {option.group !== options[n - 1]?.group && (
                <p role="presentation" className="wa-palette-group">
                  {option.group}
                </p>
              )}
              <div
                id={`wa-option-${n}`}
                role="option"
                aria-selected={n === index}
                data-index={n}
                className="wa-palette-option"
                onMouseMove={() => setActive(n)}
                onClick={() => choose(option)}
              >
                {option.icon && <Icon name={option.icon} aria-hidden />}
                <span className="min-w-0 flex-1 truncate">{option.label}</span>
                {option.hint && <span className="wa-palette-hint">{option.hint}</span>}
                {option.key && <kbd className="wa-key">{option.key}</kbd>}
              </div>
            </div>
          ))}
          {!options.length && <p className="wa-palette-empty">{empty}</p>}
        </div>
        <footer className="wa-palette-foot">
          <span>
            <kbd className="wa-key">↑</kbd>
            <kbd className="wa-key">↓</kbd> navegar
          </span>
          <span>
            <kbd className="wa-key">↵</kbd> selecionar
          </span>
          <span>
            <kbd className="wa-key">esc</kbd> fechar
          </span>
        </footer>
      </DialogContent>
    </Dialog>
  );
}
