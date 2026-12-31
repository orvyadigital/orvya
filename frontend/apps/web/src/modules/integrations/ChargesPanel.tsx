import { useNavigate, useSearchParams } from 'react-router-dom';
import { CHARGE_PROVIDER_LABEL } from '@orvya/shared';
import { Button, EmptyState, Field, Select, Skeleton } from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { useAccounts, type Account } from '@/modules/financial/api';
import {
  ChargeProviderSettings,
  type ChargeProviderKey,
} from '@/modules/financial/charge-provider/ChargeProviderPage';

/** Contas credenciadas antes da coluna `chargeProvider` são do Asaas. */
export const accountProvider = (a: Account) => a.chargeProvider ?? 'ASAAS';

const accountLabel = (a: Account) =>
  `${a.name}${a.chargeEnabled ? ' · credenciada' : a.chargeStatus === 'WEBHOOK_PENDING' ? ' · credenciamento pendente' : ''}${a.isActive ? '' : ' (inativa)'}`;

/**
 * Asaas ou Efí Bank: o credenciamento é por conta financeira, e cada conta usa um provedor só. Abre a credenciada neste
 * provedor (ou a pendente, ou a primeira ativa) e, com mais de uma conta, a escolha fica na própria página (`?conta=`).
 */
export function ChargesPanel({ provider }: { provider: ChargeProviderKey }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const accounts = useAccounts();
  if (accounts.isLoading) return <Skeleton height={160} />;
  if (accounts.isError) return <ErrorCard error={accounts.error} onRetry={() => accounts.refetch()} />;
  const all = accounts.data ?? [];
  const list = all.filter((a) => !a.chargeEnabled || accountProvider(a) === provider);
  if (!list.length) {
    const other = CHARGE_PROVIDER_LABEL[provider === 'EFI' ? 'ASAAS' : 'EFI'];
    return (
      <EmptyState
        compact
        illustration="bank"
        title={all.length ? 'Nenhuma conta financeira livre' : 'Nenhuma conta financeira'}
        description={
          all.length
            ? `As contas do escritório já cobram pelo ${other}, e cada uma usa um provedor só. Cadastre outra conta ou remova o credenciamento atual.`
            : 'O credenciamento é feito numa conta financeira.'
        }
        action={
          <Button onClick={() => navigate('/app/financial/settings')}>Cadastrar conta financeira</Button>
        }
      />
    );
  }
  const preferred =
    list.find((a) => a.chargeEnabled) ??
    list.find((a) => a.chargeStatus === 'WEBHOOK_PENDING') ??
    list.find((a) => a.isActive) ??
    list[0];
  const current = list.find((a) => a.id === params.get('conta')) ?? preferred;
  return (
    <>
      {list.length > 1 ? (
        <div className="w-full max-w-sm">
          <Field label="Conta financeira">
            <Select
              value={current.id}
              onChange={(e) =>
                setParams(
                  (p) => {
                    const next = new URLSearchParams(p);
                    next.set('conta', e.target.value);
                    return next;
                  },
                  { replace: true },
                )
              }
              options={list.map((a) => ({ value: a.id, label: accountLabel(a) }))}
            />
          </Field>
        </div>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">
          Conta financeira: <span className="text-foreground">{current.name}</span>
        </p>
      )}
      <ChargeProviderSettings
        key={`${provider}/${current.id}`}
        accountId={current.id}
        provider={provider}
        embedded
      />
    </>
  );
}
