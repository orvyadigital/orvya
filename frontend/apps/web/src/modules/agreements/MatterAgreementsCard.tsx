import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Card, Switch, useToast, type BadgeTone } from '@orvya/ui';
import { formatBRL } from '@orvya/shared';
import { api, errorMessage } from '@/lib/api';
import { date } from '@/lib/format';
import { AGREEMENTS_KEY, useAgreementsEnabled, useMatterAgreements, type MatterAgreements } from './api';
import { AuthorizationItem } from './AuthorizationItem';
import { AuthorizationModal } from './AuthorizationModal';

const TONE: Record<string, BadgeTone> = {
  PREPARING: 'neutral',
  AWAITING_SIGNATURE: 'warning',
  SIGNED: 'success',
  SETTLED: 'success',
  BROKEN: 'danger',
  DECLINED: 'danger',
};

function AgreementItem({ item: a }: { item: MatterAgreements['agreements'][number] }) {
  const paid = a.installments.filter((p) => p.paidAt).length;
  const next = a.installments.find((p) => !p.paidAt);
  return (
    <li className="space-y-1 py-3 text-sm first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <strong>{formatBRL(a.total)}</strong>
        <Badge tone={TONE[a.status] ?? 'neutral'}>
          {a.statusLabel.charAt(0).toUpperCase() + a.statusLabel.slice(1)}
        </Badge>
      </div>
      <p className="m-0 text-muted-foreground">
        {a.installments.length === 1 ? 'À vista' : `${a.installments.length} parcelas`}, {paid}{' '}
        {paid === 1 ? 'paga' : 'pagas'}
        {a.status === 'SIGNED' && next && `. Próximo vencimento em ${date(next.dueDate)}`}
      </p>
      {a.stuck && (
        <p className="m-0 text-warning-soft-foreground">
          Uma etapa não foi concluída. O Orvya continua tentando.
        </p>
      )}
      {(a.envelopeId || a.activityId) && (
        <p className="m-0 flex flex-wrap gap-3">
          {a.envelopeId && <Link to={`/app/odsign/envelopes/${a.envelopeId}`}>Ver assinatura</Link>}
          {a.activityId && <Link to={`/app/activities/${a.activityId}`}>Ver tarefa</Link>}
        </p>
      )}
    </li>
  );
}

/** Acordos pelo WhatsApp na visão geral do processo; só no escritório preparado para eles. */
export function MatterAgreementsCard({ matterId }: { matterId: string }) {
  const toast = useToast();
  const qc = useQueryClient();
  const enabled = useAgreementsEnabled();
  const { data } = useMatterAgreements(matterId, enabled);
  const [granting, setGranting] = useState(false);
  const mark = useMutation({
    mutationFn: (debtorHasLawyer: boolean) =>
      api.patch(`/agreements/matters/${matterId}/debtor-lawyer`, { debtorHasLawyer }),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: AGREEMENTS_KEY }),
  });
  if (!enabled || !data) return null;
  return (
    <Card
      title="Acordos pelo WhatsApp"
      action={
        data.canDecide && (
          <Button size="sm" variant="outline" onClick={() => setGranting(true)}>
            Autorizar condição
          </Button>
        )
      }
    >
      <div className="space-y-4">
        <Switch
          checked={mark.isPending ? mark.variables : data.debtorHasLawyer}
          disabled={!data.canEdit || mark.isPending}
          onChange={(v) => mark.mutate(v)}
          label="A parte devedora tem advogado. O assistente não negocia e encaminha para a equipe."
        />
        {data.authorizations.length > 0 && (
          <section>
            <h3 className="m-0 mb-2 text-sm font-medium">Autorizações</h3>
            <ul className="m-0 list-none divide-y divide-border p-0">
              {data.authorizations.map((a) => (
                <AuthorizationItem key={a.id} item={a} canDecide={data.canDecide} />
              ))}
            </ul>
          </section>
        )}
        {data.agreements.length > 0 ? (
          <section>
            <h3 className="m-0 mb-2 text-sm font-medium">Acordos</h3>
            <ul className="m-0 list-none divide-y divide-border p-0">
              {data.agreements.map((a) => (
                <AgreementItem key={a.id} item={a} />
              ))}
            </ul>
          </section>
        ) : (
          <p className="m-0 text-sm text-muted-foreground">Nenhum acordo feito pelo assistente.</p>
        )}
      </div>
      {granting && <AuthorizationModal matterId={matterId} onClose={() => setGranting(false)} />}
    </Card>
  );
}
