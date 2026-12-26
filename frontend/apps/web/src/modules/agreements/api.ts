import { useQuery } from '@tanstack/react-query';
import { parseISODate, toISODate } from '@orvya/shared';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';

/** Acordos pelo WhatsApp: autorizações, situação no processo e configuração (backend `Modules/Agreements`). */

export interface Terms {
  dueDate: string;
  cents: number;
}
export interface Authorization {
  id: string;
  matterId: string;
  status: 'PENDING' | 'APPROVED' | 'REFUSED' | 'USED' | 'REVOKED';
  expired: boolean;
  fromAssistant: boolean;
  reason: string | null;
  requested: Terms[];
  granted: Terms[];
  note: string | null;
  expiresAt: string | null;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  matter?: { id: string; title: string; number: string | null };
}
export interface MatterAgreements {
  debtorHasLawyer: boolean;
  canEdit: boolean;
  canDecide: boolean;
  agreements: {
    id: string;
    status: string;
    statusLabel: string;
    total: string;
    createdAt: string;
    signedAt: string | null;
    envelopeId: string | null;
    activityId: string | null;
    stuck: boolean;
    installments: { number: number; dueDate: string; value: string; paidAt: string | null }[];
  }[];
  authorizations: Authorization[];
}
interface Choice {
  id: string;
  name: string;
}
export interface AgreementSettings {
  writesEnabled: boolean;
  hasKey: boolean;
  keyCreatedAt: string | null;
  inboxId: string | null;
  maxInstallments: number;
  minInstallment: string;
  surchargePct: string;
  roundTo: string;
  firstDueDays: number;
  templateId: string | null;
  accountId: string | null;
  titleItemId: string | null;
  responsibleId: string | null;
  responsibleTeamId: string | null;
  webhookUrl: string | null;
  hasWebhookSecret: boolean;
  pending: string[];
  options: Record<'templates' | 'accounts' | 'titles' | 'teams' | 'members', Choice[]>;
}

export const AGREEMENTS_KEY = ['agreements'] as const;
export const SETTINGS_KEY = [...AGREEMENTS_KEY, 'settings'] as const;

/** Só o escritório preparado recebe a chave: sem ela, nada aparece. */
export const useAgreementsEnabled = () => useMe().features?.agreements === true;

/** Quem decide autorizações: coordenadores e administradores (a API confere de novo). */
export function useCanDecide() {
  const member = useMe().membership;
  return !!member && (member.isAdmin || member.profile === 'COORDINATOR');
}

export const useMatterAgreements = (matterId: string, enabled: boolean) =>
  useQuery({
    queryKey: [...AGREEMENTS_KEY, 'matter', matterId],
    queryFn: () => api.get<MatterAgreements>(`/agreements/matters/${matterId}`),
    enabled,
  });

/** Mesmo dia nos meses seguintes; quando o mês é mais curto, o último dia dele (como `AgreementRules::monthly`). */
export function monthly(first: string, offset: number): string {
  const date = parseISODate(first);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset + 1, 0));
  last.setUTCDate(Math.min(date.getUTCDate(), last.getUTCDate()));
  return toISODate(last);
}
