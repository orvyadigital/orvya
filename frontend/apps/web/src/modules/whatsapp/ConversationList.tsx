import { Link } from 'react-router-dom';
import type { MouseEvent, ReactNode } from 'react';
import {
  Button,
  Counter,
  Dropdown,
  EmptyState,
  Icon,
  IconButton,
  SearchBox,
  Select,
  Skeleton,
  useContextMenu,
  type MenuItem,
  Tooltip,
} from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import { ErrorCard } from '@/components/ErrorCard';
import { usePerms } from '@/lib/auth';
import { useStoredFlag } from '@/lib/storedFlag';
import { TagDot } from '@/modules/tags/TagChips';
import { uniqueById, useConversations, type Box, type Conversation, type Summary } from './api';
import { ContactAvatar } from './ContactAvatar';
import { FilterStrip } from './FilterStrip';
import { listTime } from './format';
import { usePushState } from './browserPush';
import { MessageStatus } from './MessageStatus';
import { usePushToggle } from './NotificationsPanel';
import { summaryOf, TYPE_ICON } from './Quote';
import { useCollapsingHeader } from './useCollapsingHeader';
import { useConversationActions } from './useConversationActions';

export const BOXES: { value: Exclude<Box, 'ANY'>; label: string }[] = [
  { value: 'ALL', label: 'Todas' },
  { value: 'UNREAD', label: 'Não lidas' },
  { value: 'FAVORITES', label: 'Favoritas' },
  { value: 'GROUPS', label: 'Grupos' },
  { value: 'MINE', label: 'Minhas' },
  { value: 'UNASSIGNED', label: 'Sem responsável' },
  { value: 'CLOSED', label: 'Arquivadas' },
];

const EMPTY: Record<Exclude<Box, 'ANY'>, string> = {
  MINE: 'Nenhuma conversa com você',
  UNASSIGNED: 'Nenhuma conversa sem responsável',
  ALL: 'Nenhuma conversa em aberto',
  UNREAD: 'Nenhuma conversa não lida',
  FAVORITES: 'Nenhuma conversa favorita',
  GROUPS: 'Nenhum grupo',
  CLOSED: 'Nenhuma conversa arquivada',
};

export interface ListState {
  box: Exclude<Box, 'ANY'>;
  /** Lista (etiqueta) escolhida; vale no lugar da caixa. */
  tagId: string;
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
  onDeleted,
}: {
  summary: Summary;
  state: ListState;
  onState: (patch: Partial<ListState>) => void;
  current: string | undefined;
  linkTo: (id: string) => string;
  onDeleted: (id: string) => void;
}) {
  const perms = usePerms();
  const context = useContextMenu();
  const { scroller, header } = useCollapsingHeader();
  const actions = useConversationActions(summary, onDeleted);
  const list = useConversations({
    box: state.box,
    tagId: state.tagId || undefined,
    q: state.q || undefined,
    connectionId: state.connectionId || undefined,
  });
  const items = uniqueById(list.data?.pages.flatMap((p) => p.items) ?? []);
  const many = summary.connections.length > 1;
  const numberName = (id: string) => summary.connections.find((c) => c.id === id)?.name;
  const unread: Partial<Record<Box, number>> = {
    UNREAD: summary.unread,
    MINE: summary.mine,
    UNASSIGNED: summary.unassigned,
  };
  // Uma API anterior não manda as listas.
  const lists = summary.lists ?? [];
  return (
    // Pesquisa, filtros e avisos rolam junto com as conversas e somem logo que a lista rola (31/12/2026, pedido do dono).
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
      <div ref={header} className="flex flex-col gap-2 px-3 pb-2">
        <SearchBox
          value={state.q}
          onCommit={(q) => onState({ q })}
          inputLabel="Procurar conversa"
          placeholder="Nome ou telefone"
          className="h-9 w-full [&_[data-field-frame]]:h-9 [&_input]:text-[13px]"
        />
        <FilterStrip label="Conversas" selected={state.tagId || state.box}>
          {BOXES.filter((b) => b.value !== 'GROUPS' || summary.groups).map((b) => (
            <Pill
              key={b.value}
              pressed={!state.tagId && b.value === state.box}
              onClick={() => onState({ box: b.value, tagId: '' })}
            >
              {b.label}
              {!!unread[b.value] && <span>{unread[b.value]! > 99 ? '99+' : unread[b.value]}</span>}
            </Pill>
          ))}
          {lists.map((tag) => (
            <Pill
              key={tag.id}
              pressed={tag.id === state.tagId}
              onClick={() => onState({ box: 'ALL', tagId: tag.id === state.tagId ? '' : tag.id })}
            >
              <TagDot color={tag.color} />
              {tag.name}
            </Pill>
          ))}
          {/* As listas são as etiquetas do escritório. */}
          {perms.can('admin.access') && (
            <Tooltip content="Cadastrar etiquetas">
              <Link to="/app/config/tags" aria-label="Cadastrar etiquetas" className="wa-pill" data-icon-only>
                <Icon name="plus" aria-hidden />
              </Link>
            </Tooltip>
          )}
        </FilterStrip>
        <PushInvite />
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
      {/* Com poucas conversas, a altura mínima ainda deixa a pesquisa sair da tela. */}
      <div className="min-h-full px-2 pb-2">
        {list.isError ? (
          <ErrorCard error={list.error} onRetry={() => list.refetch()} />
        ) : list.isLoading ? (
          <div className="px-2">
            <Skeleton count={8} height={56} />
          </div>
        ) : !items.length ? (
          <EmptyState
            compact
            filtered={!!state.q}
            title={
              state.q
                ? 'Nenhuma conversa encontrada'
                : state.tagId
                  ? 'Nenhuma conversa nesta lista'
                  : EMPTY[state.box]
            }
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
                items={actions.items}
                menuOpen={context.openKey === c.id}
                onContextMenu={(event) => context.open(event, c.id, () => actions.items(c))}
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
      {context.menu}
      {actions.dialog}
    </div>
  );
}

function Pill({
  pressed,
  onClick,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className="wa-pill">
      {children}
    </button>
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
    <section aria-label="Notificações" className="wa-invite flex flex-col gap-2 rounded-lg border px-4 py-3">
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

function Row({
  conversation: c,
  to,
  current,
  number,
  items,
  menuOpen,
  onContextMenu,
}: {
  conversation: Conversation;
  to: string;
  current: boolean;
  number?: string;
  items: (c: Conversation) => MenuItem[];
  menuOpen: boolean;
  onContextMenu: (event: MouseEvent<HTMLLIElement>) => void;
}) {
  const unread = c.unread > 0 || c.markedUnread;
  // Abre espaço para a seta, que aparece ao passar o mouse e fica sempre à vista no toque.
  const room =
    'transition-[padding] group-hover/row:pr-7 group-has-[[aria-expanded=true]]/row:pr-7 group-has-[button:focus-visible]/row:pr-7 pointer-coarse:pr-7';
  return (
    <li className="group/row relative" onContextMenu={onContextMenu}>
      <Link
        to={to}
        aria-current={current ? 'page' : undefined}
        className={cn(
          'flex min-h-14 min-w-0 items-center gap-2.5 rounded-control-md px-2 py-1.5 text-foreground no-underline hover:bg-action-hover hover:no-underline',
          menuOpen && 'bg-action-hover',
          current && 'bg-accent',
        )}
      >
        <ContactAvatar conversation={c} size="list" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className={cn('min-w-0 flex-1 truncate text-sm', unread ? 'font-semibold' : 'font-medium')}>
              {c.name}
            </span>
            {c.lastMessageAt && (
              <time dateTime={c.lastMessageAt} className="shrink-0 text-[13px] text-muted-foreground">
                {listTime(c.lastMessageAt)}
              </time>
            )}
          </span>
          <span className={cn('flex min-h-5 min-w-0 items-center gap-1.5', room)}>
            <LastMessage conversation={c} unread={unread} />
            {c.blocked && <Mark icon="ban" label="Contato bloqueado" />}
            {c.muted && <Mark icon="bell-slash" label="Notificações silenciadas" />}
            {c.pinned && <Mark icon="pin" label="Conversa fixada" />}
            {c.unread === 0 && c.markedUnread && (
              <span className="size-2.5 shrink-0 rounded-full bg-primary">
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
          {(number || c.handoffReason) && (
            <span className="truncate text-[11px] leading-4 text-muted-foreground">
              {c.handoffReason && <span className="text-warning">Precisa da equipe</span>}
              {c.handoffReason && number && ' · '}
              {number}
            </span>
          )}
        </span>
      </Link>
      <Dropdown
        align="end"
        trigger={(p) => (
          <IconButton
            {...p}
            label={`Opções da conversa com ${c.name}`}
            variant="ghost"
            size="icon-sm"
            // Na linha da prévia, centralizada com os ícones de fixada e silenciada; sem fundo, só o ícone escurece.
            className={cn(
              'no-fill absolute! right-1 size-7! bg-transparent! text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:bg-transparent! hover:text-foreground focus-visible:opacity-100 active:bg-transparent! aria-expanded:bg-transparent! aria-expanded:opacity-100 pointer-coarse:opacity-100',
              number || c.handoffReason ? 'top-[22px]' : 'top-6',
            )}
          >
            <Icon name="angle-down" />
          </IconButton>
        )}
        items={items(c)}
      />
    </li>
  );
}

/** A última mensagem, como no WhatsApp: a situação da que saiu do escritório, o ícone do tipo e o texto. */
function LastMessage({ conversation: c, unread }: { conversation: Conversation; unread: boolean }) {
  const last = c.lastMessage;
  const icon = last?.type ? TYPE_ICON[last.type] : undefined;
  return (
    <span
      className={cn(
        'flex min-w-0 flex-1 items-center gap-0.5 text-sm',
        unread ? 'text-foreground' : 'text-muted-foreground',
      )}
    >
      {last && last.direction === 'OUT' && last.type !== 'revoked' && last.status !== 'RECEIVED' && (
        <MessageStatus status={last.status} className="[&>.app-icon]:size-[18px]" />
      )}
      {/* No grupo, o nome de quem escreveu vem antes: o ícone fica só nas mensagens do escritório. */}
      {icon && !(c.isGroup && last?.direction === 'IN' && last.author) && (
        <Icon name={icon} aria-hidden className="wa-last-icon mr-px size-5!" />
      )}
      <span className="min-w-0 truncate">
        {last &&
          c.isGroup &&
          last.direction === 'IN' &&
          last.author &&
          last.type !== 'revoked' &&
          `${last.author}: `}
        {last ? summaryOf(last) : (c.lastPreview ?? (c.lastMessageAt ? '' : 'Conversa nova'))}
      </span>
    </span>
  );
}

const Mark = ({ icon, label }: { icon: IconName; label: string }) => (
  <>
    <Tooltip content={label}>
      <span aria-hidden className="flex shrink-0 text-muted-foreground">
        <Icon name={icon} className="size-3.5!" />
      </span>
    </Tooltip>
    <span className="sr-only">{label}</span>
  </>
);
