import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Button,
  Checkbox,
  Counter,
  Dropdown,
  EmptyState,
  Icon,
  IconButton,
  SearchBox,
  Skeleton,
  Tooltip,
  useContextMenu,
  type MenuItem,
} from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import { ErrorCard } from '@/components/ErrorCard';
import { usePerms } from '@/lib/auth';
import { plural } from '@/lib/format';
import { useStoredFlag } from '@/lib/storedFlag';
import { uniqueById, useConversations, type Conversation, type Summary } from './api';
import { usePushState } from './browserPush';
import { ContactAvatar } from './ContactAvatar';
import { ConversationTable } from './ConversationTable';
import { listTime } from './format';
import { countOf, emptyTitle, filtersOf, SORTS, STATUS, titleOf, type ListState } from './inbox';
import { useInboxCommands } from './InboxCommands';
import { usePushToggle } from './NotificationsPanel';
import { Preview } from './Preview';
import { snoozeTime } from './snooze';
import { useConversationActions } from './useConversationActions';

/** Lista da caixa escolhida, em cartões ou em tabela: situação, ordem, pesquisa e ações em lote. */
export function ConversationList({
  summary,
  state,
  onState,
  current,
  linkTo,
  onDeleted,
  searching,
  onSearching,
  lead,
  trail,
}: {
  summary: Summary;
  state: ListState;
  onState: (patch: Partial<ListState>) => void;
  current: string | undefined;
  linkTo: (id: string) => string;
  onDeleted: (id: string) => void;
  /** Campo de pesquisa aberto no lugar do título. */
  searching: boolean;
  onSearching: (open: boolean) => void;
  /** Botões nas pontas do cabeçalho: o que mostra e recolhe as caixas e, com elas recolhidas, o de nova conversa. */
  lead?: ReactNode;
  trail?: ReactNode;
}) {
  const perms = usePerms();
  const context = useContextMenu();
  const commands = useInboxCommands();
  const actions = useConversationActions(summary, onDeleted);
  const [picked, setPicked] = useState<string[]>([]);
  const searchButton = useRef<HTMLButtonElement>(null);
  const canEdit = !perms.readOnly && perms.can('records.create');
  const list = useConversations(filtersOf(state));
  const items = uniqueById(list.data?.pages.flatMap((p) => p.items) ?? []);
  const many = summary.connections.length > 1;
  const numberName = (id: string) => summary.connections.find((c) => c.id === id)?.name;
  // O que saiu da lista (fechada, adiada) deixa de estar escolhido.
  const chosen = items.filter((c) => picked.includes(c.id));
  const toggle = (id: string) =>
    setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const clear = () => setPicked([]);
  const search = searching || !!state.q;
  const status = STATUS.find((s) => s.value === state.status)!;
  const count = state.status === 'OPEN' ? countOf(state, summary) : undefined;
  const closed = state.status === 'CLOSED';

  const body = list.isError ? (
    <ErrorCard error={list.error} onRetry={() => list.refetch()} />
  ) : list.isLoading ? (
    <div className="px-2">
      <Skeleton count={8} height={56} />
    </div>
  ) : !items.length ? (
    <EmptyState
      compact
      filtered={!!state.q}
      title={emptyTitle(state)}
      description={state.q ? 'Procure pelo nome ou pelo telefone.' : undefined}
    />
  ) : state.table ? (
    <ConversationTable
      items={items}
      current={current}
      linkTo={linkTo}
      numberName={many ? numberName : undefined}
      picked={canEdit ? picked : undefined}
      onToggle={toggle}
      onToggleAll={() => setPicked(chosen.length === items.length ? [] : items.map((c) => c.id))}
      onContextMenu={(event, c) => context.open(event, c.id, () => actions.items(c))}
    />
  ) : (
    <ul className="m-0 flex list-none flex-col gap-px p-0">
      {items.map((c) => (
        <Card
          key={c.id}
          conversation={c}
          to={linkTo(c.id)}
          current={c.id === current}
          number={many && !state.connectionId ? numberName(c.connectionId) : undefined}
          items={actions.items}
          menuOpen={context.openKey === c.id}
          onContextMenu={(event) => context.open(event, c.id, () => actions.items(c))}
          picked={canEdit ? picked.includes(c.id) : undefined}
          picking={chosen.length > 0}
          onToggle={() => toggle(c.id)}
          onClose={
            canEdit
              ? () => commands.change([c], { status: c.status === 'OPEN' ? 'CLOSED' : 'OPEN' })
              : undefined
          }
        />
      ))}
    </ul>
  );

  return (
    <>
      <header className="wa-bar">
        {lead}
        {search ? (
          <SearchBox
            autoFocus={searching}
            value={state.q}
            onCommit={(q) => onState({ q })}
            inputLabel="Procurar conversa"
            placeholder="Nome ou telefone"
            className="h-8 min-w-0 flex-1 [&_[data-field-frame]]:h-8 [&_input]:text-[13px]"
          />
        ) : (
          <h2 className="wa-title">{titleOf(state, summary)}</h2>
        )}
        <IconButton
          ref={searchButton}
          label={search ? 'Fechar a pesquisa' : 'Pesquisar conversas'}
          variant="ghost"
          className="no-fill wa-tool"
          onClick={() => {
            onSearching(!search);
            if (!search) return;
            if (state.q) onState({ q: '' });
            requestAnimationFrame(() => searchButton.current?.focus());
          }}
        >
          <Icon name={search ? 'times' : 'search'} />
        </IconButton>
        {trail}
      </header>
      {chosen.length > 0 ? (
        <div role="group" aria-label="Conversas escolhidas" className="wa-filters">
          <span role="status" className="min-w-0 flex-1 truncate pl-1 text-[13px] font-semibold">
            {plural(chosen.length, 'escolhida', 'escolhidas')}
          </span>
          <IconButton
            label={closed ? 'Reabrir' : 'Fechar'}
            variant="ghost"
            className="no-fill wa-tool"
            disabled={commands.changing}
            onClick={() => commands.change(chosen, { status: closed ? 'OPEN' : 'CLOSED' }, clear)}
          >
            <Icon name={closed ? 'inbox' : 'archive'} />
          </IconButton>
          <IconButton
            label="Atribuir"
            variant="ghost"
            className="no-fill wa-tool"
            disabled={commands.changing}
            onClick={() => commands.assign(chosen, clear)}
          >
            <Icon name="user-plus" />
          </IconButton>
          <IconButton
            label="Adiar"
            variant="ghost"
            className="no-fill wa-tool"
            disabled={commands.changing}
            onClick={() => commands.snooze(chosen, clear)}
          >
            <Icon name="moon" />
          </IconButton>
          <IconButton label="Desmarcar" variant="ghost" className="no-fill wa-tool wa-plain" onClick={clear}>
            <Icon name="times" />
          </IconButton>
        </div>
      ) : (
        <div className="wa-filters">
          <Choice
            label="Situação"
            value={state.status}
            options={STATUS}
            onChange={(next) => onState({ status: next })}
          >
            {count !== undefined && `${count} `}
            {count === 1 ? 'Aberta' : status.label}
          </Choice>
          <span className="flex-1" />
          <Choice
            label="Ordem"
            align="end"
            value={state.sort}
            options={SORTS}
            onChange={(sort) => onState({ sort })}
          >
            {SORTS.find((s) => s.value === state.sort)!.label}
          </Choice>
        </div>
      )}
      {/* O respiro em cima e embaixo deixa inteiros o contorno e a sombra do cartão aberto na ponta da lista. */}
      <div className={cn('min-h-0 flex-1 overflow-auto', !state.table && 'px-2 pt-1 pb-2')}>
        {!state.table && <PushInvite />}
        {body}
        {list.hasNextPage && (
          <div className="flex justify-center py-2">
            <Button
              size="sm"
              variant="ghost"
              loading={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              Carregar mais
            </Button>
          </div>
        )}
      </div>
      <div role="group" aria-label="Forma de ver" className="wa-layouts max-lg:hidden">
        <IconButton
          label="Ver em lista"
          variant="ghost"
          className="no-fill wa-tool wa-plain"
          aria-pressed={!state.table}
          onClick={() => onState({ table: false })}
        >
          <Icon name="list" />
        </IconButton>
        <IconButton
          label="Ver em tabela"
          variant="ghost"
          className="no-fill wa-tool wa-plain"
          aria-pressed={state.table}
          onClick={() => onState({ table: true })}
        >
          <Icon name="table" />
        </IconButton>
      </div>
      {context.menu}
      {actions.dialog}
    </>
  );
}

/** Escolha curta: o que vale agora, com a seta, e as outras opções no menu. */
function Choice<T extends string>({
  label,
  value,
  options,
  align,
  onChange,
  children,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  align?: 'end';
  onChange: (value: T) => void;
  children: ReactNode;
}) {
  return (
    <Dropdown
      align={align}
      trigger={(p) => (
        <button {...p} type="button" className="wa-choice">
          <span className="sr-only">{label}: </span>
          <span className="truncate">{children}</span>
          <Icon name="sort-desc" aria-hidden />
        </button>
      )}
      items={options.map((o) => ({
        label: o.label,
        icon: o.value === value ? <Icon name="check" /> : <span aria-hidden className="size-4" />,
        onClick: () => onChange(o.value),
      }))}
    />
  );
}

const DISMISSED = 'orvya.whatsapp.push.dismissed';

/** Convite para ligar as notificações, enquanto a pessoa não liga nem o fecha. */
function PushInvite() {
  const push = usePushState();
  const toggle = usePushToggle();
  const [hidden, setHidden] = useStoredFlag(DISMISSED, false);
  if (hidden || push !== 'off') return null;
  return (
    <section
      aria-label="Notificações"
      className="wa-invite mb-2 flex flex-col gap-2 rounded-lg border px-4 py-3"
    >
      {/* Sino e X na altura da primeira linha do título; Ativar embaixo, à direita (31/12/2026, pedido do dono). */}
      <div className="flex items-start gap-3">
        <Icon name="bell" className="size-6! shrink-0 text-muted-foreground" />
        <p className="m-0 min-w-0 flex-1 text-sm leading-6 font-semibold text-foreground">
          Receba notificações de novas mensagens
        </p>
        <IconButton
          label="Dispensar"
          variant="ghost"
          size="icon-sm"
          className="no-fill wa-mini-button -mt-0.5 -mr-2"
          onClick={() => setHidden(true)}
        >
          <Icon name="times" />
        </IconButton>
      </div>
      <Button
        size="sm"
        variant="outline"
        className="self-end"
        loading={toggle.isPending}
        onClick={() => toggle.mutate(true)}
      >
        Ativar
      </Button>
    </section>
  );
}

function Card({
  conversation: c,
  to,
  current,
  number,
  items,
  menuOpen,
  picked,
  picking,
  onToggle,
  onClose,
  onContextMenu,
}: {
  conversation: Conversation;
  to: string;
  current: boolean;
  number?: string;
  items: (c: Conversation) => MenuItem[];
  menuOpen: boolean;
  /** Ausente para quem só lê. */
  picked?: boolean;
  /** Há alguma escolhida: as caixas de marcação ficam à vista. */
  picking: boolean;
  onToggle: () => void;
  onClose?: () => void;
  onContextMenu: (event: MouseEvent<HTMLLIElement>) => void;
}) {
  const unread = c.unread > 0 || c.markedUnread;
  return (
    <li
      className="wa-card"
      data-current={current || undefined}
      data-menu={menuOpen || undefined}
      data-picked={picked || undefined}
      data-picking={picking || undefined}
      onContextMenu={onContextMenu}
    >
      <Link to={to} aria-current={current ? 'page' : undefined} className="wa-card-link">
        <span className="wa-card-face">
          <ContactAvatar conversation={c} size="small" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <span className="flex min-w-0 items-center">
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-sm leading-4',
                unread ? 'font-semibold text-foreground' : 'font-normal text-muted-foreground',
              )}
            >
              {c.name}
              {number && ` · ${number}`}
            </span>
            {c.lastMessageAt && (
              <time dateTime={c.lastMessageAt} className="wa-card-time">
                {listTime(c.lastMessageAt)}
              </time>
            )}
          </span>
          <span className="flex h-4 min-w-0 items-center gap-1.5">
            <Preview conversation={c} unread={unread} />
            <span className="wa-card-marks">
              {c.handoffReason && (
                <Mark icon="exclamation-circle" label="Precisa da equipe" className="text-warning" />
              )}
              {c.priority && <Mark icon="flag" label="Prioridade" />}
              {c.snoozedUntil && <Mark icon="moon" label={`Adiada para ${snoozeTime(c.snoozedUntil)}`} />}
              {c.blocked && <Mark icon="ban" label="Contato bloqueado" />}
              {c.muted && <Mark icon="bell-slash" label="Notificações silenciadas" />}
              {c.pinned && <Mark icon="pin" label="Conversa fixada" />}
            </span>
            {c.unread === 0 && c.markedUnread && (
              <span className="size-2 shrink-0 rounded-full bg-primary">
                <span className="sr-only">Marcada como não lida</span>
              </span>
            )}
            {c.unread > 0 && (
              <>
                <Counter value={c.unread} tone="neutral" className="h-4 min-w-4 px-1 text-[10px]" />
                <span className="sr-only">
                  {c.unread === 1 ? 'mensagem não lida' : 'mensagens não lidas'}
                </span>
              </>
            )}
          </span>
        </span>
      </Link>
      {picked !== undefined && (
        <span className="wa-card-check">
          <Checkbox
            checked={picked}
            onCheckedChange={onToggle}
            aria-label={`Escolher a conversa com ${c.name}`}
          />
        </span>
      )}
      <span className="wa-card-actions">
        {onClose && (
          <IconButton
            label={`${c.status === 'OPEN' ? 'Fechar' : 'Reabrir'} a conversa com ${c.name}`}
            variant="ghost"
            className="no-fill wa-mini-button"
            onClick={onClose}
          >
            <Icon name={c.status === 'OPEN' ? 'archive' : 'inbox'} />
          </IconButton>
        )}
        <Dropdown
          align="end"
          trigger={(p) => (
            <IconButton
              {...p}
              label={`Opções da conversa com ${c.name}`}
              variant="ghost"
              className="no-fill wa-mini-button"
            >
              <Icon name="ellipsis-h" />
            </IconButton>
          )}
          items={items(c)}
        />
        {/* Guarda o lugar da hora, que fica à direita das ações. */}
        {c.lastMessageAt && (
          <span aria-hidden data-time={listTime(c.lastMessageAt)} className="wa-card-time" />
        )}
      </span>
    </li>
  );
}

const Mark = ({ icon, label, className }: { icon: IconName; label: string; className?: string }) => (
  <>
    <Tooltip content={label}>
      <span aria-hidden className={cn('flex shrink-0 text-muted-foreground', className)}>
        <Icon name={icon} className="size-3.5!" />
      </span>
    </Tooltip>
    <span className="sr-only">{label}</span>
  </>
);
