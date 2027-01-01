import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { chargeAccountSettingsSchema } from '@orvya/shared';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';

export type ChargeEnv = 'SANDBOX' | 'PRODUCTION' | 'SIMULATED';
export type ChargeProviderKey = 'ASAAS' | 'EFI';
export interface ProviderView {
  accountId: string;
  accountName: string;
  provider: ChargeProviderKey | null;
  enabled: boolean;
  environment: ChargeEnv | null;
  keyMasked: string | null;
  walletId: string | null;
  status: 'ACTIVE' | 'WEBHOOK_PENDING' | 'ERROR' | null;
  webhookUrl: string;
  webhookId: string | null;
  lastEventAt: string | null;
  credentialedAt: string | null;
  settings: z.input<typeof chargeAccountSettingsSchema> | null;
  simulatedAvailable: boolean;
  platformMode?: string;
}

export const providerPath = (accountId: string) => `/financial/accounts/${accountId}/charge-provider`;
export const providerKey = (accountId: string) => ['financial', 'accounts', accountId, 'asaas'];

/** O credenciamento de uma conta financeira. */
export function useProviderView(accountId: string) {
  return useQuery({
    queryKey: providerKey(accountId),
    queryFn: ({ signal }) => api.get<ProviderView>(providerPath(accountId), undefined, { signal }),
    enabled: !!accountId,
  });
}

/** Só administradores com acesso ao financeiro credenciam uma conta. */
export function useCanCredential() {
  const perms = usePerms();
  return perms.can('financial.access') && perms.can('admin.access') && !perms.readOnly;
}

/** A situação da conta também aparece na lista de contas e nos cards de Integrações. */
export function useRefreshAccounts() {
  const qc = useQueryClient();
  return () => void qc.invalidateQueries({ queryKey: ['financial', 'accounts'], exact: true });
}

/** Confere no Asaas se o webhook da conta existe e está ativo. */
export function useVerifyWebhook(accountId: string) {
  const toast = useToast();
  const qc = useQueryClient();
  const refreshAccounts = useRefreshAccounts();
  return useMutation({
    mutationFn: () => api.post<{ status: string }>(`${providerPath(accountId)}/webhook/verify`),
    onMutate: () => toast.loading('Verificando webhook no Asaas…'),
    onSuccess: (r, _v, toastId) => {
      void qc.invalidateQueries({ queryKey: providerKey(accountId) });
      refreshAccounts();
      if (r.status === 'ACTIVE') toast.success('Webhook encontrado e ativo.', { id: toastId });
      else if (r.status === 'ERROR')
        toast.warning('O Asaas interrompeu o envio de avisos para este webhook.', {
          id: toastId,
          description:
            'Reative o webhook no painel do Asaas, em Integrações › Webhooks, e verifique de novo.',
        });
      else toast.warning('Webhook ainda não encontrado no Asaas.', { id: toastId });
    },
    onError: (e, _v, toastId) => toast.error(errorMessage(e), { id: toastId }),
  });
}
