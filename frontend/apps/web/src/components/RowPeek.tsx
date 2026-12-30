import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ACTIVITY_TYPE_LABEL, formatCnj, type ActivityType } from '@orvya/shared';
import { Badge, Button, Skeleton } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { CollapsibleCard } from '@/components/CollapsibleCard';
import { ErrorCard } from '@/components/ErrorCard';
import { api } from '@/lib/api';
import { date, dateTime, money, relative } from '@/lib/format';
import { useMembers } from '@/lib/lookups';
import type { Activity } from '@/modules/activities/api';
import { WaitingBadge } from '@/modules/consultations/WaitingBadge';
import type { WaitingOn } from '@/modules/consultations/types';
import { envelopePath } from '@/modules/odsign/api';

interface Block<T> {
  total: number;
  items: T[];
}
interface PeekDeadline {
  id: string;
  type: ActivityType;
  title: string;
  dueDate: string | null;
  startAt: string | null;
  allDay: boolean;
  overdue: boolean;
  responsibleName: string | null;
}
interface PeekCharge {
  id: string;
  description: string;
  value: string;
  dueDate: string;
  overdue: boolean;
  chargeUrl: string | null;
}
type Charges = (Block<PeekCharge> & { value: string; overdue?: { total: number; value: string } }) | null;
interface PeekParty {
  id: string;
  contactId: string;
  name: string;
  isClient: boolean;
  roleName: string | null;
}
interface PeekMatter {
  id: string;
  title: string;
  type: 'LAWSUIT' | 'CASE';
  status: 'ACTIVE' | 'CLOSED';
  cnjNumber: string | null;
  recordNumber: string;
  lastMovementAt?: string | null;
}
interface PeekConsultation {
  id: string;
  subject: string;
  waitingOn: WaitingOn | null;
  waitingSince: string | null;
  lastNoteAt: string | null;
}
export interface MatterPeekData {
  deadlines: Block<PeekDeadline>;
  charges: Charges;
  parties: Block<PeekParty>;
}
export interface ContactPeekData {
  matters: Block<PeekMatter> & { active?: number };
  consultations?: Block<PeekConsultation>;
  charges: Charges;
  /** Os três abaixo faltam numa API anterior, e então o bloco não aparece. */
  activities?: Block<PeekDeadline> & { overdue: number };
  signatures?: Block<PeekSignature>;
  /** Nulo sem conversa ou sem o módulo. */
  whatsapp?: PeekConversation | null;
}
interface PeekSignature {
  id: string;
  subject: string;
  statusLabel: string;
  waitingFor: string | null;
  sentAt: string | null;
  expiresAt: string | null;
}
interface PeekConversation {
  id: string;
  lastMessageAt: string;
  lastPreview: string | null;
  lastDirection: 'IN' | 'OUT' | null;
  unread: number;
}

/** O resumo do contato: a mesma consulta na prévia, na ficha e no painel da conversa do WhatsApp. */
export function useContactPeek(id: string | null) {
  return useQuery({
    queryKey: ['contacts', id, 'peek'],
    queryFn: ({ signal }) => api.get<ContactPeekData>(`/contacts/${id}/peek`, undefined, { signal }),
    enabled: !!id,
  });
}

/** Quando a atividade vence ou acontece. */
export const peekWhen = (a: Pick<PeekDeadline, 'dueDate' | 'startAt' | 'allDay'>) =>
  a.dueDate ? date(a.dueDate) : a.startAt ? (a.allDay ? date(a.startAt) : dateTime(a.startAt)) : 'Sem data';

const linkClass = 'text-primary-text no-underline hover:text-primary-text-hover hover:underline';
const grid = 'grid gap-3 py-1 md:grid-cols-2 xl:grid-cols-3';

/**
 * Um bloco do resumo: cartão com o título e a quantidade à esquerda, o resumo (total, vencidos) à direita, as linhas e,
 * quando há mais do que cabe, o "Ver todos". Com `storageKey`, é o cartão recolhível das colunas laterais e da prévia.
 */
function PeekCard({
  title,
  total,
  summary,
  more,
  empty,
  add,
  hideTotal,
  footer,
  storageKey,
  children,
}: {
  title: string;
  /** Nome com que o navegador lembra se o cartão está aberto. */
  storageKey?: string;
  total: number;
  hideTotal?: boolean;
  /** Embaixo das linhas, quando "Ver todos" não leva a outra página. */
  footer?: ReactNode;
  summary?: ReactNode;
  more?: { shown: number; to: string };
  empty: string;
  /** "Adicionar" no cabeçalho do cartão recolhível, para criar já ligado ao registro. `label` diz a ação inteira. */
  add?: { label: string; text?: string; onClick: () => void };
  children: ReactNode;
}) {
  const rows = (
    <>
      {total === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col divide-y divide-border p-0">{children}</ul>
      )}
      {more && total > more.shown && (
        <Link to={more.to} className={cn('text-sm', linkClass)}>
          Ver todos ({total})
        </Link>
      )}
      {footer}
    </>
  );
  if (storageKey)
    return (
      <CollapsibleCard
        title={title}
        storageKey={storageKey}
        count={hideTotal ? undefined : total}
        action={
          add && (
            <Button variant="ghost" size="xs" aria-label={add.label} onClick={add.onClick}>
              {add.text ?? 'Adicionar'}
            </Button>
          )
        }
      >
        <div className="flex min-w-0 flex-col gap-2">
          {summary && <div className="text-sm">{summary}</div>}
          {rows}
        </div>
      </CollapsibleCard>
    );
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-2 rounded-md border border-border bg-background p-3"
    >
      <header className="flex min-w-0 items-baseline justify-between gap-3">
        <h3 className="m-0 flex items-baseline gap-1.5 text-sm font-semibold text-foreground">
          {title}
          {total > 0 && !hideTotal && (
            <span className="font-normal text-muted-foreground tabular-nums">{total}</span>
          )}
        </h3>
        {summary && <div className="min-w-0 text-right text-sm">{summary}</div>}
      </header>
      {rows}
    </section>
  );
}

/** Linha do resumo: o principal e o detalhe embaixo, à esquerda; o valor ou a situação, à direita. */
function PeekRow({ main, detail, side }: { main: ReactNode; detail?: ReactNode; side?: ReactNode }) {
  return (
    <li className="flex min-w-0 items-start justify-between gap-3 py-2 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="truncate text-sm">{main}</div>
        {detail && <div className="truncate text-xs text-muted-foreground">{detail}</div>}
      </div>
      {side && <div className="shrink-0 text-right text-sm tabular-nums">{side}</div>}
    </li>
  );
}

function ChargesCard({
  charges,
  to,
  onAdd,
  storageKey,
}: {
  charges: Charges;
  to: string;
  onAdd?: () => void;
  storageKey?: string;
}) {
  const entryHref = useOverlayHref('entry');
  if (!charges) return null;
  const overdue = charges.overdue;
  return (
    <PeekCard
      title="Cobranças em aberto"
      storageKey={storageKey}
      total={charges.total}
      empty="Nenhuma cobrança em aberto."
      add={onAdd && { label: 'Adicionar receita', onClick: onAdd }}
      more={{ shown: charges.items.length, to }}
      summary={
        charges.total > 0 && (
          <>
            <div className="font-semibold tabular-nums text-foreground">{money(charges.value)}</div>
            {!!overdue?.total && (
              <div className="text-xs text-destructive tabular-nums">{money(overdue.value)} vencido</div>
            )}
          </>
        )
      }
    >
      {charges.items.map((c) => (
        <PeekRow
          key={c.id}
          main={
            <Link to={entryHref(c.id)} className={linkClass}>
              {c.description}
            </Link>
          }
          detail={
            <>
              <span className={c.overdue ? 'text-destructive' : undefined}>
                {c.overdue ? 'Venceu' : 'Vence'} em {date(c.dueDate)}
              </span>
              {c.chargeUrl && (
                <>
                  {' · '}
                  <a href={c.chargeUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                    Fatura
                  </a>
                </>
              )}
            </>
          }
          side={<span className="font-medium text-foreground">{money(c.value)}</span>}
        />
      ))}
    </PeekCard>
  );
}

function Loading({ className = grid }: { className?: string }) {
  return (
    <div className={className} aria-busy>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-2 rounded-md border border-border bg-background p-3">
          <Skeleton height={16} width={120} />
          <Skeleton height={14} />
          <Skeleton height={14} />
        </div>
      ))}
    </div>
  );
}

/** A atividade e o lançamento abrem por cima da página (`?activity=`, `?entry=`), sem sair dela. */
function useOverlayHref(key: 'activity' | 'entry') {
  const loc = useLocation();
  return (recordId: string) => {
    const p = new URLSearchParams(loc.search);
    p.set(key, recordId);
    return `${loc.pathname}?${p}`;
  };
}

/** Linha que se expande na lista de Processos: prazos e audiências em aberto, cobranças em aberto e partes. */
export function MatterPeek({ id }: { id: string }) {
  const activityHref = useOverlayHref('activity');
  const q = useQuery({
    queryKey: ['matters', id, 'peek'],
    queryFn: ({ signal }) => api.get<MatterPeekData>(`/matters/${id}/peek`, undefined, { signal }),
  });
  if (q.isLoading) return <Loading />;
  if (q.isError || !q.data) return <ErrorCard error={q.error} onRetry={() => q.refetch()} />;
  const { deadlines, charges, parties } = q.data;
  const late = deadlines.items.filter((a) => a.overdue).length;
  return (
    <div className={grid}>
      <PeekCard
        title="Prazos e audiências"
        total={deadlines.total}
        empty="Nenhum prazo ou audiência em aberto."
        more={{ shown: deadlines.items.length, to: `/app/matters/${id}?tab=activities` }}
        summary={
          late > 0 && (
            <span className="text-destructive">{late === 1 ? '1 atrasado' : `${late} atrasados`}</span>
          )
        }
      >
        {deadlines.items.map((a) => (
          <PeekRow
            key={a.id}
            main={
              <Link to={activityHref(a.id)} className={linkClass}>
                {a.title}
              </Link>
            }
            detail={[ACTIVITY_TYPE_LABEL[a.type], a.responsibleName].filter(Boolean).join(' · ')}
            side={<span className={a.overdue ? 'text-destructive' : 'text-foreground'}>{peekWhen(a)}</span>}
          />
        ))}
      </PeekCard>
      <ChargesCard charges={charges} to="/app/financial/entries" />
      <PeekCard
        title="Partes"
        total={parties.total}
        empty="Nenhuma parte cadastrada."
        more={{ shown: parties.items.length, to: `/app/matters/${id}` }}
      >
        {parties.items.map((p) => (
          <PeekRow
            key={p.id}
            main={
              <Link to={`/app/contacts/${p.contactId}/data`} className={linkClass}>
                {p.name}
              </Link>
            }
            detail={p.roleName ?? undefined}
            side={p.isClient ? <Badge tone="info">Cliente</Badge> : undefined}
          />
        ))}
      </PeekCard>
    </div>
  );
}

/** Atividades em aberto do contato: as cinco primeiras e, a pedido, as demais. */
function ActivitiesCard({
  contactId,
  data,
  onAdd,
}: {
  contactId: string;
  data: NonNullable<ContactPeekData['activities']>;
  onAdd?: () => void;
}) {
  const activityHref = useOverlayHref('activity');
  const { name } = useMembers();
  const [all, setAll] = useState(false);
  const rest = useQuery({
    queryKey: ['activities', 'contact', contactId, 'open'],
    queryFn: ({ signal }) =>
      api.get<{ items: Activity[] }>('/activities', { contactId, status: 'OPEN', limit: 100 }, { signal }),
    enabled: all,
  });
  const items: PeekDeadline[] =
    all && rest.data
      ? rest.data.items.map((a) => ({
          ...a,
          responsibleName: a.responsibleTeam?.name ?? (a.responsibleId ? name(a.responsibleId) : null),
        }))
      : data.items;
  return (
    <PeekCard
      title="Atividades em aberto"
      storageKey="contact-activities"
      total={data.total}
      empty="Nenhuma atividade em aberto."
      add={onAdd && { label: 'Adicionar tarefa', onClick: onAdd }}
      summary={
        data.overdue > 0 && (
          <span className="text-destructive">
            {data.overdue === 1 ? '1 atrasada' : `${data.overdue} atrasadas`}
          </span>
        )
      }
      footer={
        !all &&
        data.total > data.items.length && (
          <button
            type="button"
            className={cn('cursor-pointer self-start text-left text-sm', linkClass)}
            onClick={() => setAll(true)}
          >
            Ver todas ({data.total})
          </button>
        )
      }
    >
      {items.map((a) => (
        <PeekRow
          key={a.id}
          main={
            <Link to={activityHref(a.id)} className={linkClass}>
              {a.title}
            </Link>
          }
          detail={[ACTIVITY_TYPE_LABEL[a.type], a.responsibleName].filter(Boolean).join(' · ')}
          side={<span className={a.overdue ? 'text-destructive' : 'text-foreground'}>{peekWhen(a)}</span>}
        />
      ))}
    </PeekCard>
  );
}

/** Criar a partir de cada bloco; sem a função, o bloco só mostra. */
export interface ContactPeekAdd {
  activity?: () => void;
  matter?: () => void;
  consultation?: () => void;
  charge?: () => void;
  signature?: () => void;
}

/**
 * O que está em aberto com o contato, um bloco embaixo do outro: última conversa do WhatsApp, atividades, processos,
 * atendimentos, cobranças e assinaturas. Usado na prévia da lista e na coluna da direita da ficha.
 */
export function ContactPeek({ id, add = {} }: { id: string; add?: ContactPeekAdd }) {
  const q = useContactPeek(id);
  if (q.isLoading) return <Loading className="grid gap-3" />;
  if (q.isError || !q.data) return <ErrorCard error={q.error} onRetry={() => q.refetch()} />;
  const { matters, consultations, charges, activities, signatures, whatsapp } = q.data;
  const active = matters.active;
  return (
    <div className="grid min-w-0 gap-3">
      {whatsapp && (
        <PeekCard
          title="WhatsApp"
          storageKey="contact-whatsapp"
          total={1}
          hideTotal
          empty=""
          summary={
            whatsapp.unread > 0 && (
              <Badge tone="success">
                {whatsapp.unread === 1 ? '1 não lida' : `${whatsapp.unread} não lidas`}
              </Badge>
            )
          }
        >
          <PeekRow
            main={
              <Link to={`/app/crm/conversas/${whatsapp.id}`} className={linkClass}>
                {whatsapp.lastPreview || 'Abrir conversa'}
              </Link>
            }
            detail={`${whatsapp.lastDirection === 'OUT' ? 'Enviada pelo escritório' : 'Recebida'} ${relative(whatsapp.lastMessageAt)}`}
          />
        </PeekCard>
      )}
      {activities && (
        // A chave zera o "Ver todas" ao trocar de contato.
        <ActivitiesCard key={id} contactId={id} data={activities} onAdd={add.activity} />
      )}
      <PeekCard
        title="Processos"
        storageKey="contact-matters"
        total={matters.total}
        empty="Nenhum processo."
        add={add.matter && { label: 'Adicionar processo', onClick: add.matter }}
        more={{ shown: matters.items.length, to: `/app/contacts/${id}/matters` }}
        summary={
          active !== undefined &&
          matters.total > 0 && (
            <span className="text-muted-foreground">{active === 1 ? '1 ativo' : `${active} ativos`}</span>
          )
        }
      >
        {matters.items.map((m) => (
          <PeekRow
            key={m.id}
            main={
              <Link to={`/app/matters/${m.id}`} className={cn(linkClass, 'tabular-nums')}>
                {m.cnjNumber ? formatCnj(m.cnjNumber) : `Ficha ${m.recordNumber}`}
              </Link>
            }
            detail={m.title}
            side={
              m.status === 'CLOSED' ? (
                <Badge>Encerrado</Badge>
              ) : m.lastMovementAt ? (
                <>
                  <div className="text-xs text-muted-foreground">Últ. andamento</div>
                  <div className="text-foreground">{date(m.lastMovementAt)}</div>
                </>
              ) : (
                <span className="text-xs text-muted-foreground">Sem andamentos</span>
              )
            }
          />
        ))}
      </PeekCard>
      {consultations && (
        <PeekCard
          title="Atendimentos ativos"
          storageKey="contact-consultations"
          total={consultations.total}
          empty="Nenhum atendimento ativo."
          add={add.consultation && { label: 'Adicionar atendimento', onClick: add.consultation }}
          more={{ shown: consultations.items.length, to: `/app/contacts/${id}/consultations` }}
        >
          {consultations.items.map((c) => (
            <PeekRow
              key={c.id}
              main={
                <Link to={`/app/consultations/${c.id}`} className={linkClass}>
                  {c.subject}
                </Link>
              }
              detail={
                <span className="flex min-w-0 items-center gap-1.5">
                  <WaitingBadge waitingOn={c.waitingOn} since={c.waitingSince} />
                  <span className="truncate">
                    {c.lastNoteAt ? `Último registro ${relative(c.lastNoteAt)}` : 'Sem registros'}
                  </span>
                </span>
              }
            />
          ))}
        </PeekCard>
      )}
      <ChargesCard
        charges={charges}
        to={`/app/contacts/${id}/charges`}
        onAdd={add.charge}
        storageKey="contact-charges"
      />
      {signatures && (signatures.total > 0 || add.signature) && (
        <PeekCard
          title="Assinaturas em curso"
          storageKey="contact-signatures"
          total={signatures.total}
          empty="Nenhum documento aguardando assinatura."
          add={add.signature && { label: 'Enviar para assinatura', text: 'Enviar', onClick: add.signature }}
          more={{ shown: signatures.items.length, to: `/app/contacts/${id}/signatures` }}
        >
          {signatures.items.map((s) => (
            <PeekRow
              key={s.id}
              main={
                <Link to={envelopePath(s.id)} className={linkClass}>
                  {s.subject}
                </Link>
              }
              detail={s.waitingFor ? `Aguarda ${s.waitingFor}` : s.statusLabel}
              side={
                s.expiresAt && (
                  <span className="text-xs text-muted-foreground">Vence em {date(s.expiresAt)}</span>
                )
              }
            />
          ))}
        </PeekCard>
      )}
    </div>
  );
}
