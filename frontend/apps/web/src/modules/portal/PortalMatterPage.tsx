import { ErrorCard } from '@/components/ErrorCard';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { MATTER_STATUS_LABEL, MATTER_TYPE_LABEL, MODALITY_LABEL } from '@orvya/shared';
import {
  Icon,
  BackLink,
  Badge,
  Card,
  DescriptionList,
  EmptyState,
  PageHeader,
  RichTextView,
  Skeleton,
} from '@orvya/ui';
import { api, ApiError } from '@/lib/api';
import { movementWhen } from '@/lib/brasilia';
import { date, dateTime } from '@/lib/format';
import { muted, PortalDocumentList, timeline, timelineItem, type PortalDocument } from './PortalDocumentList';

interface Detail {
  id: string;
  recordNumber: string;
  title: string;
  type: 'LAWSUIT' | 'CASE';
  status: 'ACTIVE' | 'CLOSED';
  cnjFormatted: string | null;
  actionType: string | null;
  court: string | null;
  subject: string | null;
  distributedAt: string | null;
  lastMovementAt: string | null;
  responsibleName: string | null;
  movements: { id: string; occurredAt: string; contentHtml: string }[];
  hearings: {
    id: string;
    title: string;
    startAt: string;
    location: string | null;
    modality: keyof typeof MODALITY_LABEL | null;
    meetingUrl: string | null;
  }[];
  documents: PortalDocument[];
}

/** Portal: detalhe do processo — andamentos compartilhados, próximas audiências e documentos. */
export default function PortalMatterPage() {
  const { id } = useParams();
  const q = useQuery({
    queryKey: ['portal', 'matter', id],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<Detail>(`/portal/matters/${id}`, undefined, { signal }),
    retry: false,
  });
  // O link de volta do design system, o mesmo do aplicativo e do Super Admin (link de rota, e não botão).
  const back = <BackLink to="/portal" label="Meus processos" />;
  if (q.isLoading) return <Skeleton count={5} height={48} />;
  if (q.isError)
    return (
      <>
        <PageHeader title="Processo" back={back} />
        <ErrorCard
          onRetry={() => q.refetch()}
          error={q.error}
          title={
            q.error instanceof ApiError && q.error.status === 404
              ? 'Processo não encontrado.'
              : 'Não foi possível carregar o processo.'
          }
        />
      </>
    );
  const d = q.data!;
  const optional: [string, string | null][] = [
    ['Número', d.cnjFormatted],
    ['Classe', d.actionType],
    ['Juízo', d.court],
    ['Distribuído em', date(d.distributedAt)],
    ['Advogado responsável', d.responsibleName],
  ];
  return (
    <>
      <PageHeader
        title={d.title}
        back={back}
        subtitle={
          <Badge status tone={d.status === 'ACTIVE' ? 'success' : 'neutral'}>
            {MATTER_STATUS_LABEL[d.status]}
          </Badge>
        }
      />
      <div className="grid-main-side">
        <div className="stack">
          <Card title="Andamentos">
            {d.movements.length === 0 ? (
              <EmptyState
                compact
                illustration="history"
                title="Nenhum andamento compartilhado"
                description="O escritório compartilha aqui os andamentos relevantes."
              />
            ) : (
              <ul className={timeline}>
                {d.movements.map((m) => (
                  <li key={m.id} className={timelineItem}>
                    <div className={muted}>{movementWhen(m.occurredAt)}</div>
                    <RichTextView html={m.contentHtml} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="stack">
          <Card title="Dados do processo">
            <DescriptionList
              items={[
                ['Ficha', d.recordNumber],
                ['Tipo', MATTER_TYPE_LABEL[d.type]],
                ...optional.filter(([, value]) => value),
              ]}
            />
          </Card>
          <Card title="Próximas audiências" icon={<Icon name="calendar-alt" />}>
            {d.hearings.length === 0 ? (
              <EmptyState compact illustration="calendar" title="Nenhuma audiência agendada" />
            ) : (
              <ul className={timeline}>
                {d.hearings.map((h) => (
                  <li key={h.id} className={timelineItem}>
                    <strong>{h.title}</strong>
                    <div className={muted}>{dateTime(h.startAt)}</div>
                    <div className={muted}>
                      {[h.modality ? MODALITY_LABEL[h.modality] : null, h.location]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    {h.meetingUrl && (
                      <a
                        href={h.meetingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-link"
                      >
                        Acessar sala virtual
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Documentos">
            {d.documents.length === 0 ? (
              <EmptyState compact illustration="documents" title="Nenhum documento compartilhado" />
            ) : (
              <PortalDocumentList documents={d.documents} />
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
