import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CHARGE_PROVIDER_LABEL } from '@orvya/shared';
import { Banner, Field, RadioGroup, Select, Skeleton, TextInput, useToast } from '@orvya/ui';
import { BrandIcon } from '@/components/BrandIcon';
import { ErrorCard } from '@/components/ErrorCard';
import { api } from '@/lib/api';
import { applyApiErrors } from '@/lib/forms';
import { ConnectDialog, type ConnectPhase } from '@/modules/connections/ConnectDialog';
import { chargesGuide } from '@/modules/connections/guides';
import { useAccounts } from '@/modules/financial/api';
import {
  providerKey,
  providerPath,
  useCanCredential,
  useProviderView,
  useRefreshAccounts,
  type ChargeEnv,
  type ChargeProviderKey,
  type ProviderView,
} from './api';
import { ManualWebhookModal } from './ManualWebhookModal';

/** Juros ao mês que a Efí aceita; os salvos na conta podem ser de quando ela cobrava por outro provedor. */
const EFI_MAX_INTEREST = 9.9;
const LOGO: Record<ChargeProviderKey, string> = { ASAAS: 'asaas.ico', EFI: 'efi.png' };
const spaces = (value: string) => (/\s/.test(value) ? 'Não pode conter espaços.' : null);

/** A chave do Asaas diz de que ambiente ela é. */
function asaasKeyError(env: ChargeEnv, key: string) {
  if (env === 'SANDBOX' && key.startsWith('$aact_prod_'))
    return 'Chave de produção usada no ambiente Sandbox.';
  if (env === 'PRODUCTION' && key.startsWith('$aact_hmlg_'))
    return 'Chave de Sandbox usada no ambiente de Produção.';
  return spaces(key);
}

/**
 * A janela que credencia uma conta financeira no Asaas ou na Efí (01/01/2027, pedido do dono; antes, cartões na página): a
 * apresentação e, depois, a conta, o ambiente e as credenciais. O servidor testa a conexão antes de gravar. Com `accountId`,
 * a conta já está escolhida; com `replacing`, só troca a credencial e começa direto nela.
 */
export function ChargeConnectModal({
  provider,
  accountId,
  replacing,
  onClose,
}: {
  provider: ChargeProviderKey;
  accountId?: string;
  replacing?: boolean;
  onClose: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const canEdit = useCanCredential();
  const refreshAccounts = useRefreshAccounts();
  const efi = provider === 'EFI';
  const label = CHARGE_PROVIDER_LABEL[provider];

  const [phase, setPhase] = useState<ConnectPhase>(replacing ? 'steps' : 'intro');
  const [chosen, setChosen] = useState('');
  const [pickedEnv, setPickedEnv] = useState<ChargeEnv | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [manual, setManual] = useState<{ accountId: string; url: string; token: string } | null>(null);

  // Cada conta usa um provedor só: as que já cobram não entram na escolha. Com `accountId` não há escolha, mesmo que outra
  // tela tenha deixado a lista em cache.
  const accounts = useAccounts(!accountId);
  const free = accountId ? [] : (accounts.data ?? []).filter((a) => !a.chargeEnabled);
  const id =
    accountId ?? (free.find((a) => a.id === chosen) ?? free.find((a) => a.isActive) ?? free[0])?.id ?? '';
  const view = useProviderView(canEdit ? id : '');
  const data = view.data;
  const env: ChargeEnv =
    pickedEnv ?? data?.environment ?? (data?.simulatedAvailable ? 'SIMULATED' : 'PRODUCTION');

  const lowerInterest = efi && Number(data?.settings?.interestPct ?? 0) > EFI_MAX_INTEREST;

  const keyError = asaasKeyError(env, apiKey);
  const idError = spaces(clientId);
  const secretError = spaces(clientSecret);
  const filled =
    env === 'SIMULATED' ||
    (efi ? !!clientId && !!clientSecret && !idError && !secretError : !!apiKey && !keyError);

  const connect = useMutation({
    mutationFn: () =>
      api.post<ProviderView & { webhook?: { manualSetup?: { url: string; token: string } } }>(
        `${providerPath(id)}/connect`,
        {
          provider,
          environment: env,
          ...(env === 'SIMULATED' ? {} : efi ? { clientId, clientSecret } : { apiKey }),
          ...(lowerInterest ? { settings: { interestPct: EFI_MAX_INTEREST } } : {}),
        },
      ),
    onMutate: () => toast.loading(`Conectando com o ${label}…`),
    onSuccess: (r, _v, toastId) => {
      qc.setQueryData(providerKey(id), r);
      refreshAccounts();
      if (r.provider === 'EFI' || r.status === 'ACTIVE')
        toast.success(`${label} conectado.`, { id: toastId });
      else toast.warning('Credencial salva. O webhook ainda precisa ser ativado.', { id: toastId });
      if (r.webhook?.manualSetup) setManual({ accountId: id, ...r.webhook.manualSetup });
      else onClose();
    },
    onError: (e, _v, toastId) => applyApiErrors(e, null, toast, toastId),
  });

  // A conta guardada: depois de credenciada, ela sai da escolha.
  if (manual) return <ManualWebhookModal accountId={manual.accountId} setup={manual} onClose={onClose} />;

  const empty = canEdit && !accountId && accounts.isSuccess && !free.length;
  const ready = canEdit && !!data && filled;
  const run = () => {
    if (empty) {
      onClose();
      navigate('/app/config/finance/accounts');
    } else if (ready && !connect.isPending) connect.mutate();
  };

  const credentials = efi ? (
    <>
      <Field
        label="Client_Id"
        required
        htmlFor="efi-id"
        error={idError}
        hint={`As credenciais de ${env === 'PRODUCTION' ? 'produção' : 'homologação'} da aplicação.`}
      >
        <TextInput
          id="efi-id"
          autoComplete="off"
          maxLength={300}
          value={clientId}
          invalid={!!idError}
          onChange={(e) => setClientId(e.target.value.trim())}
        />
      </Field>
      <Field label="Client_Secret" required htmlFor="efi-secret" error={secretError}>
        <TextInput
          id="efi-secret"
          type="password"
          autoComplete="off"
          maxLength={300}
          value={clientSecret}
          invalid={!!secretError}
          onChange={(e) => setClientSecret(e.target.value.trim())}
        />
      </Field>
    </>
  ) : (
    <Field
      label="Chave de API"
      required
      htmlFor="as-key"
      error={keyError}
      hint={`A chave começa com ${env === 'PRODUCTION' ? '$aact_prod_' : '$aact_hmlg_'}.`}
    >
      <TextInput
        id="as-key"
        type="password"
        autoComplete="off"
        maxLength={300}
        value={apiKey}
        invalid={!!keyError}
        onChange={(e) => setApiKey(e.target.value.trim())}
      />
    </Field>
  );

  const content = () => {
    if (!canEdit)
      return <Banner tone="info">Somente administradores com acesso ao financeiro podem conectar.</Banner>;
    if (empty)
      return (
        <Banner
          tone="info"
          title={accounts.data?.length ? 'Nenhuma conta financeira livre' : 'Nenhuma conta financeira'}
        >
          {accounts.data?.length
            ? 'As contas do escritório já emitem cobranças, e cada uma usa um provedor só. Cadastre outra conta.'
            : 'A conexão é feita numa conta financeira. Cadastre a primeira.'}
        </Banner>
      );
    const failed = !accountId && accounts.isError ? accounts : view.isError ? view : null;
    if (failed) return <ErrorCard error={failed.error} onRetry={() => void failed.refetch()} />;
    return (
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        {free.length > 1 && (
          <Field label="Conta financeira" htmlFor="charge-account">
            <Select
              id="charge-account"
              value={id}
              onChange={(e) => {
                setChosen(e.target.value);
                setPickedEnv(null);
              }}
              options={free.map((a) => ({ value: a.id, label: a.isActive ? a.name : `${a.name} (inativa)` }))}
            />
          </Field>
        )}
        {data ? (
          <>
            {free.length <= 1 && (
              <p className="m-0 text-sm text-muted-foreground">
                Conta financeira: <span className="text-foreground">{data.accountName}</span>
              </p>
            )}
            <Field label="Ambiente" required>
              <RadioGroup<ChargeEnv>
                value={env}
                onChange={setPickedEnv}
                options={[
                  { value: 'PRODUCTION', label: 'Produção' },
                  { value: 'SANDBOX', label: efi ? 'Homologação (testes)' : 'Sandbox (testes)' },
                  ...(data.simulatedAvailable
                    ? [{ value: 'SIMULATED' as const, label: 'Simulado (demonstração)' }]
                    : []),
                ]}
              />
            </Field>
            {env === 'SIMULATED' ? (
              <Banner tone="info">
                A plataforma está em modo de demonstração: cobranças fictícias, sem credencial do {label}.
              </Banner>
            ) : (
              credentials
            )}
            {lowerInterest && (
              <Banner tone="warning">
                Os juros salvos nesta conta passam do limite da Efí e serão reduzidos para 9,9% ao mês.
              </Banner>
            )}
          </>
        ) : (
          <Skeleton count={3} />
        )}
        {/* Envio pelo Enter num campo de texto. */}
        <button type="submit" hidden aria-hidden tabIndex={-1} />
      </form>
    );
  };

  return (
    <ConnectDialog
      guide={chargesGuide(
        provider,
        label,
        <BrandIcon file={LOGO[provider]} size={24} className="rounded-[4px]" />,
      )}
      phase={phase}
      known={replacing}
      onPhase={setPhase}
      onClose={onClose}
      launch={{
        label: empty ? 'Cadastrar conta financeira' : 'Conectar',
        loading: connect.isPending,
        disabled: !empty && !ready,
        run,
      }}
    >
      {content()}
    </ConnectDialog>
  );
}
