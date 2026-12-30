import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, Button, EmptyState, FilterButton, FilterChips, Icon, SearchBox, Skeleton } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { ErrorCard } from '@/components/ErrorCard';
import { api } from '@/lib/api';
import { date, dateTime, money, plural } from '@/lib/format';
import { useDebounced } from '@/lib/useDebounced';
import { envelopePath } from '@/modules/odsign/api';

type Type = 'WHATSAPP' | 'MESSAGE' | 'NOTE' | 'ACTIVITY' | 'DOCUMENT' | 'CHARGE' | 'SIGNATURE' | 'COMMENT';
type Kind = Type | 'PAYMENT';

interface TimelineItem {
  id: string;
  kind: Kind;
  at: string;
  /** Dia sem hora (pagamento). */
  dateOnly: boolean;
  title: string;
  text: string | null;
  by: string | null;
  status: string | null;
  /** Registro que o item abre. */
  targetId: string;
  matter: { id: string; title: string } | null;
  /** WhatsApp: mensagens do dia e de quem é a última. */
  count?: number;
  direction?: 'IN' | 'OUT';
  value?: string;
  dueDate?: string | null;
}
interface TimelinePage {
  items: TimelineItem[];
  nextCursor: string | null;
  /** Tipos que a pessoa pode ver neste escritório. */
  types: Type[];
}

const TYPE_LABEL: Record<Type, string> = {
  WHATSAPP: 'WhatsApp',
  MESSAGE: 'Mensagens enviadas',
  NOTE: 'Atendimentos',
  ACTIVITY: 'Atividades concluídas',
  DOCUMENT: 'Documentos',
  CHARGE: 'Cobranças',
  SIGNATURE: 'Assinaturas',
  COMMENT: 'Comentários',
};
const KIND_ICON: Record<Kind, IconName> = {
  WHATSAPP: 'whatsapp',
  MESSAGE: 'paper-plane',
  NOTE: 'user-calendar',
  ACTIVITY: 'check-square',
  DOCUMENT: 'file-alt',
  CHARGE: 'hand-holding-usd',
  PAYMENT: 'check-circle',
  SIGNATURE: 'odsign',
  COMMENT: 'comments',
};
const KIND_LABEL: Record<Kind, string> = {
  WHATSAPP: 'WhatsApp',
  MESSAGE: 'Mensagem enviada',
  NOTE: 'Atendimento',
  ACTIVITY: 'Atividade',
  DOCUMENT: 'Documento',
  CHARGE: 'Cobrança criada',
  PAYMENT: 'Pagamento recebido',
  SIGNATURE: 'Assinatura',
  COMMENT: 'Comentário',
};

const monthFormat = new Intl.DateTimeFormat('pt-BR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'America/Sao_Paulo',
});
const month = (at: string) => {
  const text = monthFormat.format(new Date(at));
  return text.charAt(0).toUpperCase() + text.slice(1);
};

const linkClass = 'text-primary-text no-underline hover:text-primary-text-hover hover:underline';

function Item({ item, contactId }: { item: TimelineItem; contactId: string }) {
  const loc = useLocation();
  const href = (): string => {
    switch (item.kind) {
      case 'WHATSAPP':
        return `/app/crm/conversas/${item.targetId}`;
      case 'NOTE':
        return `/app/consultations/${item.targetId}`;
      case 'ACTIVITY': {
        // A atividade abre por cima da ficha (`?activity=`), sem sair dela.
        const p = new URLSearchParams(loc.search);
        p.set('activity', item.targetId);
        return `${loc.pathname}?${p}`;
      }
      case 'SIGNATURE':
        return envelopePath(item.targetId);
      case 'MESSAGE':
        return `/app/contacts/${contactId}/messages`;
      case 'DOCUMENT':
        return `/app/contacts/${contactId}/documents`;
      case 'COMMENT':
        return `/app/contacts/${contactId}/comments`;
      default: {
        // O lançamento também abre por cima.
        const p = new URLSearchParams(loc.search);
        p.set('entry', item.targetId);
        return `${loc.pathname}?${p}`;
      }
    }
  };
  const details: ReactNode[] = [
    KIND_LABEL[item.kind],
    item.count ? plural(item.count, 'mensagem no dia', 'mensagens no dia') : null,
    item.by && `por ${item.by}`,
    item.dueDate && `vence em ${date(item.dueDate)}`,
  ].filter(Boolean);
  return (
    <li className="flex min-w-0 gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground">
      <span
        aria-hidden
        className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"
      >
        <Icon name={KIND_ICON[item.kind]} size="sm" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3">
          <div className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">
            <Link to={href()} className={linkClass}>
              {item.title}
            </Link>
          </div>
          <time dateTime={item.at} className="shrink-0 text-xs text-muted-foreground tabular-nums">
            {item.dateOnly ? date(item.at) : dateTime(item.at)}
          </time>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
          <span>{details.join(' · ')}</span>
          {item.status && <Badge>{item.status}</Badge>}
          {item.value && (
            <span className="font-medium text-foreground tabular-nums">{money(item.value)}</span>
          )}
        </div>
        {item.text && (
          <p className="m-0 mt-1 line-clamp-3 text-sm [overflow-wrap:anywhere]">
            {item.kind === 'WHATSAPP' && item.direction === 'OUT' && (
              <span className="text-muted-foreground">Escritório: </span>
            )}
            {item.text}
          </p>
        )}
        {item.matter && (
          <Link to={`/app/matters/${item.matter.id}`} className={`text-xs ${linkClass}`}>
            {item.matter.title}
          </Link>
        )}
      </div>
    </li>
  );
}

/** Tudo o que o escritório fez com o contato, do mais recente para o mais antigo, com pesquisa e filtro por tipo. */
export function ContactTimeline({ contactId }: { contactId: string }) {
  const [q, setQ] = useState('');
  const [types, setTypes] = useState('');
  const term = useDebounced(q).trim();
  const list = useInfiniteQuery({
    queryKey: ['contacts', 'timeline', contactId, { q: term, types }],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      api.get<TimelinePage>(
        `/contacts/${contactId}/timeline`,
        { q: term || undefined, types: types || undefined, cursor: pageParam },
        { signal },
      ),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  // O cursor é uma posição: item novo entre duas páginas repetiria o último da anterior.
  const items = [
    ...new Map(
      (list.data?.pages ?? []).flatMap((page) => page.items).map((item) => [item.id, item]),
    ).values(),
  ];
  const months = new Map<string, TimelineItem[]>();
  for (const item of items) {
    const key = month(item.at);
    months.set(key, [...(months.get(key) ?? []), item]);
  }
  const groups = [
    {
      key: 'types',
      title: 'Tipo',
      multiple: true,
      options: (list.data?.pages[0]?.types ?? (Object.keys(TYPE_LABEL) as Type[])).map((value) => ({
        value,
        label: TYPE_LABEL[value],
      })),
    },
  ];
  return (
    <section aria-label="Linha do tempo" className="flex min-w-0 flex-col gap-3">
      <h2 className="m-0 text-base font-semibold">Linha do tempo</h2>
      <div className="flex flex-wrap items-center gap-2">
        <FilterButton
          title="Filtros da linha do tempo"
          groups={groups}
          value={{ types }}
          onApply={(value) => setTypes(value.types ?? '')}
        />
        <SearchBox inputLabel="Buscar na linha do tempo" value={q} onChange={setQ} />
      </div>
      <FilterChips groups={groups} value={{ types }} onRemove={() => setTypes('')} />
      {list.isLoading ? (
        <Skeleton count={4} height={64} />
      ) : list.isError && !items.length ? (
        <ErrorCard error={list.error} onRetry={() => list.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          compact
          illustration="inbox"
          title={term || types ? 'Nada encontrado' : 'Nenhuma interação registrada'}
          description={
            term || types
              ? 'Mude a pesquisa ou o filtro.'
              : 'Conversas, atendimentos, atividades concluídas, documentos e assinaturas aparecem aqui.'
          }
        />
      ) : (
        [...months].map(([name, rows]) => (
          <section key={name} aria-label={name} className="mt-2 flex min-w-0 flex-col gap-3">
            <h3 className="m-0 text-base font-normal text-foreground">{name}</h3>
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {rows.map((item) => (
                <Item key={item.id} item={item} contactId={contactId} />
              ))}
            </ul>
          </section>
        ))
      )}
      {list.hasNextPage && (
        <Button
          variant="outline"
          className="self-start"
          loading={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Mostrar mais
        </Button>
      )}
    </section>
  );
}
