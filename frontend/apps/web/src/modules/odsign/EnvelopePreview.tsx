import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Skeleton } from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { QuickAction, QuickActionBar } from '@/components/QuickActions';
import { PreviewDrawer, PreviewLine } from '@/components/RecordPreview';
import { linkClass, PeekCard, PeekRow } from '@/components/RowPeek';
import { api } from '@/lib/api';
import { dateTime, plural } from '@/lib/format';
import { envelopePath, type EnvelopeDetail, type EnvelopeItem } from './api';
import { inProgress, recipientStatus, StatusCell } from './parts';
import { useEnvelopeActions } from './useEnvelopeActions';

/**
 * Prévia do envelope numa gaveta, sem sair da lista: ações rápidas, datas e vínculos, a situação de cada destinatário e
 * os documentos. Os dados da linha aparecem na hora; os destinatários vêm da mesma consulta dos detalhes.
 */
export function EnvelopePreview({
  envelope,
  connected,
  onClose,
}: {
  envelope: EnvelopeItem;
  connected: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const key = ['odsign', 'envelope', envelope.id];
  const detail = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api.get<EnvelopeDetail>(`/odsign/envelopes/${envelope.id}`, undefined, { signal }),
  });
  const actions = useEnvelopeActions({
    connected,
    onChanged: (data) => qc.setQueryData(key, data),
    onDeleted: onClose,
  });
  const d = detail.data;
  const e: EnvelopeItem = d ?? envelope;
  return (
    <PreviewDrawer
      name={e.subject}
      badge={
        // Em curso, só o selo: quem está na vez aparece nos destinatários.
        inProgress(e.status) ? (
          <Badge tone="warning" solid>
            Pendente
          </Badge>
        ) : (
          <StatusCell e={e} />
        )
      }
      open={{ label: 'Abrir envelope', to: envelopePath(e.id) }}
      onClose={onClose}
    >
      <QuickActionBar>
        {actions.quick(e).map((action) => (
          <QuickAction
            key={action.label}
            icon={action.icon}
            label={action.label}
            text={action.text}
            onClick={action.run}
          />
        ))}
      </QuickActionBar>
      <dl className="m-0">
        <PreviewLine label="Remetente">{d?.sender.name ?? e.senderName ?? '—'}</PreviewLine>
        {d?.sentAt && <PreviewLine label="Enviado em">{dateTime(d.sentAt)}</PreviewLine>}
        {e.completedAt && <PreviewLine label="Concluído em">{dateTime(e.completedAt)}</PreviewLine>}
        {inProgress(e.status) && e.expiresAt && (
          <PreviewLine label="Expira em">{dateTime(e.expiresAt)}</PreviewLine>
        )}
        {e.deletedAt ? (
          <PreviewLine label="Excluído em">{dateTime(e.deletedAt)}</PreviewLine>
        ) : (
          <PreviewLine label="Última alteração">{dateTime(e.updatedAt)}</PreviewLine>
        )}
        {e.contact && (
          <PreviewLine label="Contato">
            <Link to={`/app/contacts/${e.contact.id}/data`} className={linkClass}>
              {e.contact.name}
            </Link>
          </PreviewLine>
        )}
        {e.matter && (
          <PreviewLine label="Processo" wrap>
            <Link to={`/app/matters/${e.matter.id}`} className={linkClass}>
              {e.matter.title}
            </Link>
          </PreviewLine>
        )}
      </dl>
      {detail.isLoading ? (
        <div className="flex flex-col gap-2 rounded-lg border border-border p-4" aria-busy>
          <Skeleton height={16} width={120} />
          <Skeleton height={14} />
          <Skeleton height={14} />
        </div>
      ) : !d ? (
        <ErrorCard error={detail.error} onRetry={() => detail.refetch()} />
      ) : (
        <div className="grid min-w-0 gap-3">
          <PeekCard
            title="Destinatários"
            storageKey="envelope-recipients"
            total={d.recipients.length}
            empty="Nenhum destinatário."
          >
            {d.recipients.map((r) => {
              const status = recipientStatus(r);
              return (
                <PeekRow
                  key={r.id ?? `${r.routingOrder}-${r.name}`}
                  main={
                    r.contact ? (
                      <Link to={`/app/contacts/${r.contact.id}/data`} className={linkClass}>
                        {r.name}
                      </Link>
                    ) : (
                      r.name
                    )
                  }
                  detail={
                    <span className={status.tone === 'danger' ? 'text-destructive' : undefined}>
                      {status.text}
                    </span>
                  }
                  side={r.current ? <Badge tone="primary">Na vez</Badge> : undefined}
                />
              );
            })}
          </PeekCard>
          <PeekCard
            title="Documentos"
            storageKey="envelope-documents"
            total={d.documents.length}
            empty="Nenhum documento."
          >
            {d.documents.map((doc) => (
              <PeekRow
                key={doc.id ?? doc.name}
                main={<span title={doc.name}>{doc.name}</span>}
                detail={doc.pages ? plural(doc.pages, 'página', 'páginas') : undefined}
              />
            ))}
          </PeekCard>
        </div>
      )}
      {actions.dialogs}
    </PreviewDrawer>
  );
}
