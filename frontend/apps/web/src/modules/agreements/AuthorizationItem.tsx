import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, useConfirm, useToast, type BadgeTone } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { AGREEMENTS_KEY, type Authorization } from './api';
import { AuthorizationModal, termsText } from './AuthorizationModal';

const STATUS: Record<Authorization['status'], { tone: BadgeTone; label: string }> = {
  PENDING: { tone: 'warning', label: 'Aguardando decisão' },
  APPROVED: { tone: 'success', label: 'Autorizado' },
  REFUSED: { tone: 'danger', label: 'Recusado' },
  USED: { tone: 'neutral', label: 'Usado num acordo' },
  REVOKED: { tone: 'neutral', label: 'Cancelado' },
};

/** Um pedido ou uma autorização, com as ações que ainda cabem. */
export function AuthorizationItem({ item: a, canDecide }: { item: Authorization; canDecide: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [approving, setApproving] = useState(false);
  const act = useMutation({
    mutationFn: (action: 'refuse' | 'revoke') =>
      action === 'refuse'
        ? api.post(`/agreements/authorizations/${a.id}/decide`, { approve: false })
        : api.post(`/agreements/authorizations/${a.id}/revoke`),
    onSuccess: (_r, action) =>
      toast.success(action === 'refuse' ? 'Pedido recusado.' : 'Autorização cancelada.'),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: AGREEMENTS_KEY }),
  });
  const ask = async (action: 'refuse' | 'revoke') => {
    const ok = await confirm(
      action === 'refuse'
        ? {
            title: 'Recusar este pedido?',
            message: 'O assistente será avisado de que a condição não foi aceita.',
            confirmLabel: 'Recusar',
            danger: true,
          }
        : {
            title: 'Cancelar esta autorização?',
            message: 'O assistente deixa de poder fechar o acordo nessas condições.',
            confirmLabel: 'Cancelar autorização',
            cancelLabel: 'Voltar',
            danger: true,
          },
    );
    if (ok) act.mutate(action);
  };
  const usable = a.status === 'APPROVED' && !a.expired;
  const status = a.expired ? { tone: 'neutral' as const, label: 'Vencido' } : STATUS[a.status];
  return (
    <li className="space-y-2 py-3 first:pt-0 last:pb-0">
      {a.matter && (
        <Link to={`/app/matters/${a.matter.id}`} className="block text-sm font-medium">
          {a.matter.title}
          {a.matter.number && (
            <span className="block font-normal text-muted-foreground">{a.matter.number}</span>
          )}
        </Link>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>{termsText(a.status === 'PENDING' || !a.granted.length ? a.requested : a.granted)}</span>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      {a.reason && <p className="m-0 text-sm text-muted-foreground">Motivo informado: {a.reason}</p>}
      {a.note && <p className="m-0 text-sm text-muted-foreground">Observação: {a.note}</p>}
      <p className="m-0 text-xs text-muted-foreground">
        {a.status === 'PENDING'
          ? `Pedido pelo assistente em ${dateTime(a.createdAt)}`
          : `Decidido por ${a.decidedBy ?? 'pessoa removida'} em ${dateTime(a.decidedAt)}`}
        {usable && `. Vale até ${dateTime(a.expiresAt)}`}
      </p>
      {canDecide && a.status === 'PENDING' && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setApproving(true)} disabled={act.isPending}>
            Aprovar
          </Button>
          <Button size="sm" variant="outline" onClick={() => ask('refuse')} loading={act.isPending}>
            Recusar
          </Button>
        </div>
      )}
      {canDecide && usable && (
        <Button size="sm" variant="outline" onClick={() => ask('revoke')} loading={act.isPending}>
          Cancelar autorização
        </Button>
      )}
      {approving && (
        <AuthorizationModal matterId={a.matterId} request={a} onClose={() => setApproving(false)} />
      )}
    </li>
  );
}
