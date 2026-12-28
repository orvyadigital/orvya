import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ALERT_CATEGORY_LABEL, type AlertCategory, type MovementHearingSuggestion } from '@orvya/shared';
import {
  Button,
  Checkbox,
  Dropdown,
  EmptyState,
  Icon,
  IconButton,
  Modal,
  Skeleton,
  Tooltip,
  useToast,
  type IconName,
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@orvya/ui/shadcn/hover-card';
import { ErrorCard } from '@/components/ErrorCard';
import { api, errorMessage } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { AlertContext } from './AlertContext';
import { alertAge, formatAlertText } from './alertPresentation';
import { HearingSuggestions } from './HearingSuggestions';
import { CATEGORY_ORDER, type AlertRow } from './types';
import { useAlertCounts } from './useAlertCounts';
import { useNotificationMarks } from './useNotificationMarks';

const PAGE = 20;
/** Teto de avisos escolhidos um a um em cada pedido (o do servidor). */
const BATCH = 500;
/** Folga, em px, para considerar que a rolagem chegou ao fim da lista (arredondamento do navegador). */
const END_TOLERANCE = 2;
/** Medidas do painel de notificações do HubSpot (27/12/2026): cabeçalho de 69 px, título de 20/24 a 40 px da borda. */
const HEADER =
  '[&_[data-slot=drawer-header]]:min-h-[69px] [&_[data-slot=drawer-header]]:pr-5 [&_[data-slot=drawer-header]]:pl-5 sm:[&_[data-slot=drawer-header]]:pl-10 [&_[data-slot=drawer-title]]:text-xl [&_[data-slot=drawer-title]]:leading-6 [&_[data-slot=drawer-title]]:font-medium';

/** Botões do painel sem a caixa e sem a cor dos botões do app, como no HubSpot. */
const PLAIN = 'no-fill bg-transparent! text-foreground! hover:bg-secondary! aria-expanded:bg-secondary!';

type Tab = 'UNREAD' | 'ALL' | 'TRASH';
type Action = 'READ' | 'UNREAD' | 'TRASH' | 'RESTORE';

const TABS: { key: Tab; label: string; list: string }[] = [
  { key: 'UNREAD', label: 'Não lidas', list: 'Notificações não lidas' },
  { key: 'ALL', label: 'Todas', list: 'Todas as notificações' },
  { key: 'TRASH', label: 'Lixeira', list: 'Notificações na lixeira' },
];
const FILTER: Record<Tab, Record<string, boolean>> = {
  UNREAD: { unread: true },
  ALL: {},
  TRASH: { trashed: true },
};
const EMPTY: Record<Tab, { title: string; description?: string }> = {
  UNREAD: { title: 'Tudo em dia', description: 'As notificações novas aparecem aqui.' },
  ALL: { title: 'Nenhuma notificação' },
  TRASH: {
    title: 'Nenhuma notificação excluída',
    description: 'As notificações que você excluir ficam aqui e podem ser restauradas.',
  },
};
const ACTION: Record<Action, { label: string; icon: IconName; done: (count: number) => string }> = {
  READ: {
    label: 'Marcar como lida',
    icon: 'envelope-open',
    done: (n) => (n === 1 ? 'Notificação marcada como lida.' : `${n} notificações marcadas como lidas.`),
  },
  UNREAD: {
    label: 'Marcar como não lida',
    icon: 'envelope',
    done: (n) =>
      n === 1 ? 'Notificação marcada como não lida.' : `${n} notificações marcadas como não lidas.`,
  },
  TRASH: {
    label: 'Excluir',
    icon: 'trash-alt',
    done: (n) =>
      n === 1 ? 'Notificação movida para a lixeira.' : `${n} notificações movidas para a lixeira.`,
  },
  RESTORE: {
    label: 'Restaurar',
    icon: 'undo-alt',
    done: (n) => (n === 1 ? 'Notificação restaurada.' : `${n} notificações restauradas.`),
  },
};

/** O aviso que muda (novo andamento no mesmo grupo) recebe outro `createdAt`: para a lista, é outro. */
const versionOf = (a: AlertRow) => `${a.id}:${a.createdAt}`;

/** Abas do painel: 48 px de altura e, sob a aba aberta, o traço de 2 px das abas do app (tabs.css), sobre a linha de 1 px. As setas trocam de aba. */
function PanelTabs({
  value,
  unread,
  onChange,
}: {
  value: Tab;
  unread: number;
  onChange: (tab: Tab) => void;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = TABS.findIndex((tab) => tab.key === value);
    const next = {
      ArrowRight: (index + 1) % TABS.length,
      ArrowLeft: (index - 1 + TABS.length) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    onChange(TABS[next].key);
    event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div role="tablist" aria-label="Notificações" className="flex min-w-0" onKeyDown={onKeyDown}>
      {TABS.map((tab) => {
        const active = tab.key === value;
        return (
          <button
            key={tab.key}
            id={`notifications-tab-${tab.key}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls="notifications-panel"
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(tab.key)}
            className={cn(
              'group/tab no-fill relative h-12 cursor-pointer bg-transparent px-3.5 text-sm whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:px-7',
              active ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {tab.label}
            {tab.key === 'UNREAD' && unread > 0 && ` (${unread})`}
            <span
              aria-hidden
              className={cn(
                'absolute inset-x-0.5 -bottom-px h-0.5 rounded-full',
                active ? 'bg-primary-action' : 'bg-border opacity-0 group-hover/tab:opacity-100',
              )}
            />
          </button>
        );
      })}
    </div>
  );
}

/** Ação do cartão: círculo de 28 px com borda, sobre o fundo do painel. */
function RoundAction({ action, title, onClick }: { action: Action; title: string; onClick: () => void }) {
  const { label, icon } = ACTION[action];
  return (
    <IconButton
      size="icon-sm"
      variant="ghost"
      label={label}
      aria-label={`${label}: ${title}`}
      className="no-fill size-7 rounded-full! border border-border! bg-background! text-foreground hover:bg-secondary!"
      onClick={onClick}
    >
      <Icon name={icon} size="xs" aria-hidden />
    </IconButton>
  );
}

/**
 * Notificação do painel, no desenho do HubSpot: a caixa de seleção, o título, a idade à direita e uma linha com o vínculo
 * e a mensagem. Com o mouse em cima, as ações entram no lugar da idade e a prévia, com o texto inteiro, abre à esquerda
 * do painel. O cartão inteiro abre a notificação.
 */
function PanelItem({
  alert: a,
  actions,
  selected,
  disabled,
  onSelect,
  onOpen,
  onAction,
  onHearingSuggestion,
}: {
  alert: AlertRow;
  actions: Action[];
  selected: boolean;
  disabled: boolean;
  onSelect: (selected: boolean) => void;
  onOpen: () => void;
  onAction: (action: Action) => void;
  onHearingSuggestion: (suggestion: MovementHearingSuggestion) => void;
}) {
  const unread = !a.readAt;
  const title = formatAlertText(a.title);
  const body = a.body && formatAlertText(a.body);
  const shown = `${title} ${body ?? ''}`;
  const buttons = actions.map((action) => (
    <RoundAction key={action} action={action} title={title} onClick={() => onAction(action)} />
  ));
  return (
    <HoverCard openDelay={350} closeDelay={150}>
      <HoverCardTrigger
        asChild
        // Só o mouse abre a prévia: pelo teclado, o foco percorre a lista sem cobrir a página.
        onFocus={(event) => event.preventDefault()}
      >
        <li
          data-unread={unread || undefined}
          data-selected={selected || undefined}
          className="group/alert relative border-b border-border px-5 py-2.5 text-sm hover:bg-list-hover data-[selected]:bg-list-selected"
        >
          <div className="flex min-w-0 items-start gap-3">
            <Checkbox
              aria-label={`Selecionar ${title}`}
              checked={selected}
              disabled={disabled}
              onCheckedChange={(checked) => onSelect(checked === true)}
              className="z-1 mt-px"
            />
            <div className="min-w-0 flex-1 group-hover/alert:pr-16 group-has-[:focus-visible]/alert:pr-16">
              {/* O título é o botão e cobre o cartão inteiro; a caixa, as ações e a sugestão de audiência ficam acima dele. */}
              <button
                type="button"
                className="block w-full cursor-pointer bg-transparent p-0 text-left outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
                onClick={onOpen}
              >
                <span
                  className={cn(
                    'relative block truncate leading-[22px] text-foreground',
                    unread ? 'font-semibold' : 'font-normal',
                  )}
                >
                  {unread && <span className="sr-only">Não lida: </span>}
                  {title}
                  <span className="sr-only"> · {ALERT_CATEGORY_LABEL[a.category]}</span>
                </span>
              </button>
              <p className="m-0 truncate text-xs leading-[19px] text-muted-foreground">
                <AlertContext alert={a} shown={shown} className="not-last:after:content-['_·_']" />
                {body ? (
                  <span>{body}</span>
                ) : (
                  !a.matter && !a.contextLabel && ALERT_CATEGORY_LABEL[a.category]
                )}
              </p>
            </div>
            <time
              dateTime={a.createdAt}
              title={dateTime(a.createdAt)}
              className="shrink-0 leading-[22px] whitespace-nowrap text-muted-foreground tabular-nums group-hover/alert:invisible group-has-[:focus-visible]/alert:invisible"
            >
              {alertAge(a.createdAt)}
            </time>
          </div>
          <div className="absolute top-2.5 right-5 z-1 flex gap-2 opacity-0 group-hover/alert:opacity-100 group-has-[:focus-visible]/alert:opacity-100 pointer-coarse:pointer-events-none">
            {buttons}
          </div>
          {!!a.matter && !!a.hearingSuggestions?.length && (
            <div className="relative z-1 w-fit max-w-full pl-8">
              <HearingSuggestions alert={a} onSelect={onHearingSuggestion} />
            </div>
          )}
        </li>
      </HoverCardTrigger>
      <HoverCardContent
        side="left"
        align="start"
        sideOffset={10}
        collisionPadding={8}
        className="w-[316px] p-5 text-sm max-lg:hidden"
      >
        <p className="m-0 font-semibold [overflow-wrap:anywhere] text-foreground">{title}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {a.link && (
            <Button
              variant="outline"
              size="sm"
              className="no-fill h-7 rounded-full! border border-border! bg-background! px-3 text-foreground! hover:bg-secondary!"
              onClick={onOpen}
            >
              Abrir
            </Button>
          )}
          {buttons}
        </div>
        <div className="mt-4 max-h-[50dvh] overflow-y-auto text-xs leading-[19px] [overflow-wrap:anywhere] text-muted-foreground">
          <AlertContext alert={a} shown={shown} as="p" className="m-0 mb-2 text-foreground" />
          {body && <p className="m-0 mb-2 whitespace-pre-line">{body}</p>}
          <p className="m-0">
            {ALERT_CATEGORY_LABEL[a.category]} · {dateTime(a.createdAt)}
          </p>
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}

/**
 * Painel do sino, no desenho do painel de notificações do HubSpot (27/12/2026), nas cores do Orvya: gaveta de 478 px à
 * direita com as abas Não lidas, Todas e Lixeira, "Selecionar tudo" e o filtro por tipo, que dão lugar às ações quando há
 * seleção. "Selecionar tudo" vale para a aba e o tipo inteiros, também o que ainda não carregou. A página seguinte carrega
 * quando a rolagem chega ao fim. Fecha com o X, com Esc, com o clique fora, ao abrir uma notificação e ao trocar de página.
 */
export function NotificationsPanel({
  open,
  onClose,
  onHearingSuggestion,
}: {
  open: boolean;
  onClose: () => void;
  /** A sugestão de audiência abre o formulário ou a revisão fora do painel, que fecha antes. */
  onHearingSuggestion: (alert: AlertRow, suggestion: MovementHearingSuggestion) => void;
}) {
  const navigate = useNavigate();
  const toast = useToast();
  const counts = useAlertCounts();
  const [tab, setTab] = useState<Tab>('UNREAD');
  const [category, setCategory] = useState<AlertCategory | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string> | 'ALL'>(() => new Set());
  /** O que saiu da aba nesta abertura (para a lixeira ou dela), na hora, sem esperar a lista do servidor. */
  const [moved, setMoved] = useState<ReadonlyMap<string, 'TRASH' | 'RESTORE'>>(() => new Map());
  const [busy, setBusy] = useState(false);
  const filter = { ...FILTER[tab], ...(category ? { category } : {}) };
  const list = useInfiniteQuery({
    queryKey: ['alerts', 'panel', tab, category],
    queryFn: ({ pageParam, signal }) =>
      api.get<{ items: AlertRow[]; nextCursor: string | null; total: number }>(
        '/alerts',
        { ...filter, limit: PAGE, ...(pageParam ? { cursor: pageParam } : {}) },
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: open,
    refetchInterval: open ? 60_000 : false,
  });
  const rows = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);
  // Notificações marcadas uma a uma nesta aba: continuam no lugar até trocar de aba ou fechar, para desfazer.
  const marks = useNotificationMarks(rows);
  const { reset, refresh } = marks;
  const items = useMemo(() => {
    const away = tab === 'TRASH' ? 'RESTORE' : 'TRASH';
    return marks.items.filter((a) => moved.get(versionOf(a)) !== away);
  }, [marks.items, moved, tab]);

  // Próxima página só quando a rolagem chega ao fim da lista (ou quando a lista nem chega a encher o painel).
  const content = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = list;
  const canLoadMore = open && hasNextPage && !list.isFetching && !list.isError;
  useEffect(() => {
    const el = content.current?.closest<HTMLElement>('[data-slot="modal-body"]');
    if (!el || !canLoadMore) return;
    const onScroll = () => {
      if (el.scrollHeight - el.scrollTop - el.clientHeight <= END_TOLERANCE) void fetchNextPage();
    };
    if (el.scrollHeight <= el.clientHeight) void fetchNextPage();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [items, canLoadMore, fetchNextPage]);

  const clear = useCallback(() => setPicked(new Set()), []);
  const show = (nextTab: Tab, nextCategory: AlertCategory | null) => {
    if (nextTab === tab && nextCategory === category) return;
    setTab(nextTab);
    setCategory(nextCategory);
    clear();
    reset();
    content.current?.closest('[data-slot="modal-body"]')?.scrollTo?.({ top: 0 });
  };
  // Recomeça a cada abertura.
  useEffect(() => {
    if (!open) return;
    setTab('UNREAD');
    setCategory(null);
    setMoved(new Map());
    clear();
    reset();
  }, [open, clear, reset]);

  const isPicked = (a: AlertRow) => picked === 'ALL' || picked.has(a.id);
  const chosen = items.filter(isPicked);
  const count =
    picked === 'ALL' ? Math.max(list.data?.pages.at(-1)?.total ?? 0, items.length) : chosen.length;
  const pick = (a: AlertRow, on: boolean) => {
    const next = new Set(chosen.map((row) => row.id));
    if (on) next.add(a.id);
    else next.delete(a.id);
    setPicked(next);
  };

  /** `null`: a aba inteira, até a notificação mais nova que está à vista. */
  const run = async (action: Action, targets: AlertRow[] | null) => {
    const touched = targets ?? items;
    if (busy || !touched.length) return;
    const leaves = action === 'TRASH' || action === 'RESTORE';
    const before = moved;
    setBusy(true);
    if (leaves) setMoved(new Map([...before, ...touched.map((a) => [versionOf(a), action] as const)]));
    try {
      let updated = 0;
      if (targets) {
        const versions = targets.map(({ id, createdAt }) => ({ id, createdAt }));
        for (let i = 0; i < versions.length; i += BATCH)
          updated += (
            await api.post<{ updated: number }>('/alerts/bulk', {
              action,
              items: versions.slice(i, i + BATCH),
            })
          ).updated;
      } else {
        const newest = items.reduce((max, a) => (a.createdAt > max ? a.createdAt : max), items[0].createdAt);
        const scope = {
          ...(category ? { category } : {}),
          ...(tab === 'UNREAD' ? { unread: true } : {}),
          before: newest,
        };
        updated = (await api.post<{ updated: number }>('/alerts/bulk', { action, scope })).updated;
      }
      clear();
      reset();
      toast.success(updated ? ACTION[action].done(updated) : 'Nada mudou: as notificações já estavam assim.');
    } catch (error) {
      if (leaves) setMoved(before);
      toast.error(errorMessage(error));
    } finally {
      await refresh();
      // Na aba inteira, quem decide o que mudou é o servidor: a já lida que ainda estava à vista não sai com as não lidas.
      if (!targets) setMoved(before);
      setBusy(false);
    }
  };
  const go = (path: string) => {
    onClose();
    navigate(path);
  };
  const actionsFor = (a: AlertRow): Action[] =>
    tab === 'TRASH' ? ['RESTORE'] : [a.readAt ? 'UNREAD' : 'READ', 'TRASH'];
  const bulkActions: Action[] =
    tab === 'TRASH'
      ? ['RESTORE']
      : [picked !== 'ALL' && chosen.every((a) => a.readAt) ? 'UNREAD' : 'READ', 'TRASH'];

  const loaded = !list.isLoading && !(list.isError && !list.isFetchNextPageError);
  const empty = loaded && !items.length && !hasNextPage && !list.isFetchNextPageError;
  const bar: ReactNode = (!empty || category) && (
    <div className="flex h-10 items-center gap-3 border-b border-muted-foreground/60 bg-popover px-5 text-sm">
      <Checkbox
        aria-label={count ? 'Limpar a seleção' : 'Selecionar tudo'}
        checked={picked === 'ALL'}
        indeterminate={picked !== 'ALL' && count > 0}
        disabled={busy || !items.length}
        onCheckedChange={() => (count ? clear() : setPicked('ALL'))}
      />
      {count > 0 ? (
        <>
          <span role="status" className="min-w-0 flex-1 truncate">
            {count} {count === 1 ? 'selecionada' : 'selecionadas'}
          </span>
          {bulkActions.map((action) => (
            <Button
              key={action}
              variant="ghost"
              size="sm"
              disabled={busy}
              className={cn(PLAIN, 'px-2 font-semibold! max-sm:px-1 max-sm:text-xs!')}
              onClick={() => void run(action, picked === 'ALL' ? null : chosen)}
            >
              {ACTION[action].label}
            </Button>
          ))}
        </>
      ) : (
        <>
          <span aria-hidden className="flex min-w-0 items-center gap-1">
            Selecionar tudo
            <Tooltip content="Vale para todas as notificações desta aba e do tipo escolhido, também as que ainda não carregaram.">
              <span className="inline-flex text-muted-foreground">
                <Icon name="info-circle" size="xs" />
              </span>
            </Tooltip>
          </span>
          <div className="ml-auto flex shrink-0 items-center">
            <span aria-hidden>Tipo:</span>
            <Dropdown
              align="end"
              trigger={(p) => (
                <Button
                  {...p}
                  variant="ghost"
                  size="sm"
                  className={cn(PLAIN, 'px-2 font-semibold!')}
                  aria-label={`Tipo: ${category ? ALERT_CATEGORY_LABEL[category] : 'Todos'}`}
                >
                  {category ? ALERT_CATEGORY_LABEL[category] : 'Todos'}
                  <Icon name="angle-down" size="xs" aria-hidden />
                </Button>
              )}
              items={[
                { label: 'Todos', onClick: () => show(tab, null) },
                ...CATEGORY_ORDER.map((key) => ({
                  label: ALERT_CATEGORY_LABEL[key],
                  onClick: () => show(tab, key),
                })),
              ]}
            />
          </div>
        </>
      )}
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      placement="drawer"
      width={478}
      title="Notificações"
      unpadded
      dividers
      className={HEADER}
    >
      <div ref={content} className="flex min-h-full flex-col">
        <div className="sticky top-0 z-[2] bg-popover">
          <div className="flex items-center justify-between border-b border-muted-foreground/60 pr-3">
            <PanelTabs
              value={tab}
              unread={counts.data?.unread ?? 0}
              onChange={(next) => show(next, category)}
            />
            <div className="flex shrink-0 items-center">
              <IconButton
                size="icon-sm"
                variant="ghost"
                className={PLAIN}
                label="Ver todas na página"
                onClick={() => go('/app/alerts')}
              >
                <Icon name="expand" aria-hidden />
              </IconButton>
              <IconButton
                size="icon-sm"
                variant="ghost"
                className={PLAIN}
                label="Escolher o que receber"
                onClick={() => go('/app/profile/notifications')}
              >
                <Icon name="cog" aria-hidden />
              </IconButton>
            </div>
          </div>
          {bar}
        </div>
        <div
          id="notifications-panel"
          role="tabpanel"
          aria-labelledby={`notifications-tab-${tab}`}
          className={cn('flex-1', empty && 'bg-muted')}
        >
          {list.isError && !list.isFetchNextPageError ? (
            <div className="p-5">
              <ErrorCard error={list.error} onRetry={() => list.refetch()} />
            </div>
          ) : list.isLoading ? (
            <div className="p-5">
              <Skeleton height={44} count={6} />
            </div>
          ) : empty ? (
            <div className="px-5 py-10">
              <EmptyState
                illustration="notifications"
                {...(category ? { title: 'Nenhuma notificação deste tipo' } : EMPTY[tab])}
              />
            </div>
          ) : (
            items.length > 0 && (
              <ul className="m-0 list-none p-0" aria-label={TABS.find(({ key }) => key === tab)!.list}>
                {items.map((a) => (
                  <PanelItem
                    key={a.id}
                    alert={a}
                    actions={actionsFor(a)}
                    selected={isPicked(a)}
                    disabled={busy}
                    onSelect={(on) => pick(a, on)}
                    onOpen={() => marks.open(a, go)}
                    onAction={(action) =>
                      action === 'READ' || action === 'UNREAD' ? marks.toggleRead(a) : void run(action, [a])
                    }
                    onHearingSuggestion={(suggestion) => onHearingSuggestion(a, suggestion)}
                  />
                ))}
              </ul>
            )
          )}
          {list.isFetchNextPageError && !isFetchingNextPage && (
            <div className="p-5">
              <ErrorCard
                title="Não foi possível carregar mais notificações."
                error={list.error}
                onRetry={() => fetchNextPage()}
              />
            </div>
          )}
          {isFetchingNextPage && (
            <div role="status" aria-label="Carregando mais notificações" className="p-5">
              <Skeleton height={44} count={2} />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
