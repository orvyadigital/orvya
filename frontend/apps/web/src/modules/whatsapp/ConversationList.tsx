import { Link } from 'react-router-dom';
import { Button, Counter, EmptyState, SearchBox, Select, Skeleton } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { ErrorCard } from '@/components/ErrorCard';
import { useConversations, type Box, type Conversation, type Summary } from './api';
import { ContactAvatar } from './ContactAvatar';
import { listTime } from './format';

export const BOXES: { value: Exclude<Box, 'ANY'>; label: string }[] = [
  { value: 'MINE', label: 'Minhas' },
  { value: 'UNASSIGNED', label: 'Sem responsável' },
  { value: 'ALL', label: 'Todas' },
  { value: 'CLOSED', label: 'Concluídas' },
];

const EMPTY: Record<Exclude<Box, 'ANY'>, string> = {
  MINE: 'Nenhuma conversa com você',
  UNASSIGNED: 'Nenhuma conversa sem responsável',
  ALL: 'Nenhuma conversa em aberto',
  CLOSED: 'Nenhuma conversa concluída',
};

export interface ListState {
  box: Exclude<Box, 'ANY'>;
  q: string;
  connectionId: string;
}

/** Lista das conversas: caixas, busca por nome ou telefone e, com mais de um número, o filtro por número. */
export function ConversationList({
  summary,
  state,
  onState,
  current,
  linkTo,
}: {
  summary: Summary;
  state: ListState;
  onState: (patch: Partial<ListState>) => void;
  current: string | undefined;
  linkTo: (id: string) => string;
}) {
  const list = useConversations({
    box: state.box,
    q: state.q || undefined,
    connectionId: state.connectionId || undefined,
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const seen = new Set<string>();
  const items = rows.filter((c) => !seen.has(c.id) && !!seen.add(c.id));
  const many = summary.connections.length > 1;
  const numberName = (id: string) => summary.connections.find((c) => c.id === id)?.name;
  const unread: Partial<Record<Box, number>> = { MINE: summary.mine, UNASSIGNED: summary.unassigned };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-2.5 px-4 pb-2.5">
        <SearchBox
          value={state.q}
          onCommit={(q) => onState({ q })}
          inputLabel="Procurar conversa"
          placeholder="Nome ou telefone"
          className="h-10 w-full [&_[data-field-frame]]:h-10 [&_[data-field-frame]]:rounded-full"
        />
        <div role="group" aria-label="Conversas" className="flex gap-2 overflow-x-auto p-0.5">
          {BOXES.map((b) => (
            <button
              key={b.value}
              type="button"
              aria-pressed={b.value === state.box}
              onClick={() => onState({ box: b.value })}
              className={cn(
                'flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border px-3 text-sm whitespace-nowrap',
                b.value === state.box
                  ? 'bg-accent font-medium text-accent-foreground'
                  : 'text-muted-foreground hover:bg-action-hover',
              )}
            >
              {b.label}
              {!!unread[b.value] && <Counter value={unread[b.value]!} tone="neutral" />}
            </button>
          ))}
        </div>
        {many && (
          <Select
            aria-label="Número do escritório"
            value={state.connectionId}
            onChange={(e) => onState({ connectionId: e.target.value })}
            placeholder="Todos os números"
            options={summary.connections.map((c) => ({ value: c.id, label: c.name }))}
          />
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3">
        {list.isError ? (
          <ErrorCard error={list.error} onRetry={() => list.refetch()} />
        ) : list.isLoading ? (
          <div className="px-2">
            <Skeleton count={6} height={72} />
          </div>
        ) : !items.length ? (
          <EmptyState
            compact
            filtered={!!state.q}
            title={state.q ? 'Nenhuma conversa encontrada' : EMPTY[state.box]}
            description={state.q ? 'Procure pelo nome ou pelo telefone.' : undefined}
          />
        ) : (
          <ul className="m-0 flex list-none flex-col gap-px p-0">
            {items.map((c) => (
              <Row
                key={c.id}
                conversation={c}
                to={linkTo(c.id)}
                current={c.id === current}
                number={many ? numberName(c.connectionId) : undefined}
              />
            ))}
          </ul>
        )}
        {list.hasNextPage && (
          <div className="flex justify-center pt-2">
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
    </div>
  );
}

function Row({
  conversation: c,
  to,
  current,
  number,
}: {
  conversation: Conversation;
  to: string;
  current: boolean;
  number?: string;
}) {
  const details = [number, c.assignedTo?.name].filter(Boolean).join(' · ');
  return (
    <li>
      <Link
        to={to}
        aria-current={current ? 'page' : undefined}
        className={cn(
          'flex min-h-[72px] min-w-0 items-center gap-[15px] rounded-xl px-2.5 py-2 text-foreground no-underline hover:bg-action-hover hover:no-underline',
          current && 'bg-accent',
        )}
      >
        <ContactAvatar conversation={c} size="list" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-baseline gap-2">
            <span
              className={cn('min-w-0 flex-1 truncate text-base', c.unread ? 'font-semibold' : 'font-medium')}
            >
              {c.name}
            </span>
            {c.lastMessageAt && (
              <time dateTime={c.lastMessageAt} className="shrink-0 text-xs text-muted-foreground">
                {listTime(c.lastMessageAt)}
              </time>
            )}
          </span>
          <span className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                'min-w-0 flex-1 truncate text-sm',
                c.unread ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {c.lastDirection === 'OUT' && 'Escritório: '}
              {c.lastPreview ?? 'Conversa nova'}
            </span>
            {c.unread > 0 && (
              <>
                <Counter value={c.unread} tone="neutral" />
                <span className="sr-only">
                  {c.unread === 1 ? 'mensagem não lida' : 'mensagens não lidas'}
                </span>
              </>
            )}
          </span>
          {(details || c.handoffReason) && (
            <span className="truncate text-xs text-muted-foreground">
              {c.handoffReason && <span className="text-warning">Precisa da equipe</span>}
              {c.handoffReason && details && ' · '}
              {details}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
