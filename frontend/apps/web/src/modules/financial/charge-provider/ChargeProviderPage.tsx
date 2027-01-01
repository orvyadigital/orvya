import { useEditorGuard } from '@/lib/useEditorGuard';
import { useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Icon,
  Banner,
  Button,
  Card,
  CopyButton,
  DescriptionList,
  Field,
  FormRow,
  PageHeader,
  Select,
  Skeleton,
  Switch,
  Textarea,
  TextInput,
  useConfirm,
  useToast,
} from '@orvya/ui';
import { CHARGE_PROVIDER_LABEL, chargeAccountSettingsSchema, chargeEnvironmentLabel } from '@orvya/shared';
import { api, errorMessage } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { applyApiErrors, fieldError, onInvalid } from '@/lib/forms';
import { ErrorCard } from '@/components/ErrorCard';
import { AdjustInput } from '../AdjustInput';
import { EfiCertificateCard } from './EfiCertificateCard';
import {
  providerKey,
  providerPath,
  useCanCredential,
  useProviderView,
  useRefreshAccounts,
  useVerifyWebhook,
  type ChargeProviderKey,
  type ProviderView,
} from './api';
import { ChargeConnectModal } from './ChargeConnectModal';

// Credenciamento do provedor de cobrança da conta financeira: Asaas (chave de API, webhook da conta) ou
// Efí Bank (Client_Id/Client_Secret da API Cobranças, notificação em cada cobrança) — doc 06 §A.11.2 e doc 07.

type SettingsForm = z.input<typeof chargeAccountSettingsSchema>;
/** A Efí aceita até 0,33% de juros ao dia: acima disso, o boleto sairia com menos do que a tela mostra. */
const efiSettingsSchema = chargeAccountSettingsSchema.extend({
  interestPct: z.coerce.number().min(0, 'Mínimo 0').max(9.9, 'Máximo 9,9').default(1),
});

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: 'Webhook ativo',
  WEBHOOK_PENDING: 'Webhook pendente de cadastro manual',
  ERROR: 'Erro na integração',
};
const EFI_STATUS_LABEL: Record<string, string> = { ACTIVE: 'Ativa', ERROR: 'Erro na integração' };

export default function ChargeProviderPage() {
  const { id = '' } = useParams();
  return <ChargeProviderSettings accountId={id} />;
}

/**
 * Credenciamento de uma conta financeira: conectar e trocar a credencial abrem a janela (`ChargeConnectModal`); aqui ficam a
 * situação da conta e os padrões de cobrança. `embedded` tira o cabeçalho da página: em Configurações › Integrações o painel
 * já mostra o título e a escolha da conta. `provider` é o do card aberto lá: sem ele, a pessoa escolhe aqui.
 */
export function ChargeProviderSettings({
  accountId: id,
  provider: only,
  embedded = false,
}: {
  accountId: string;
  provider?: ChargeProviderKey;
  embedded?: boolean;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const canEdit = useCanCredential();
  const refreshAccounts = useRefreshAccounts();
  const base = providerPath(id);
  const key = providerKey(id);
  const q = useProviderView(id);
  const data = q.data;
  const provider = data?.provider ?? only ?? 'ASAAS';
  const efi = provider === 'EFI';
  const label = CHARGE_PROVIDER_LABEL[provider];
  /** O provedor cuja janela de conexão está aberta. */
  const [connecting, setConnecting] = useState<ChargeProviderKey | null>(null);

  const form = useForm<SettingsForm>({
    resolver: zodResolver(efi ? efiSettingsSchema : chargeAccountSettingsSchema),
    defaultValues: {
      finePct: 2,
      interestPct: 1,
      discount: null,
      instructions: '',
      notifyPayer: false,
      registerFees: true,
      daysToWriteOff: null,
    },
  });
  useEffect(() => {
    if (!data || editor.dirty) return;
    editor.hydrate();
    if (data.settings)
      form.reset({
        finePct: 2,
        interestPct: 1,
        notifyPayer: false,
        registerFees: true,
        daysToWriteOff: null,
        ...data.settings,
        instructions: data.settings.instructions ?? '',
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const saveSettings = useMutation({
    mutationFn: (settings: unknown) => api.put<ProviderView>(`${base}/settings`, settings),
    onMutate: () => toast.loading('Salvando padrões de cobrança…'),
    onSuccess: (r, _v, toastId) => {
      qc.setQueryData(key, r);
      form.reset(form.getValues());
      editor.commit();
      toast.success('Padrões de cobrança salvos.', { id: toastId });
    },
    onError: (e, _v, toastId) => applyApiErrors(e, form.setError, toast, toastId),
  });

  const editor = useEditorGuard(form.watch(), saveSettings.isPending);

  const verify = useVerifyWebhook(id);

  const disconnect = useMutation({
    mutationFn: () => api.del(base),
    onMutate: () => toast.loading('Removendo credenciamento…'),
    onSuccess: (_r, _v, toastId) => {
      qc.invalidateQueries({ queryKey: key });
      refreshAccounts();
      toast.success('Credenciamento removido.', { id: toastId });
    },
    onError: (e, _v, toastId) => toast.error(errorMessage(e), { id: toastId }),
  });

  if (q.isLoading)
    return (
      <>
        {!embedded && <PageHeader title="Credenciamento de cobranças" />}
        <Card>
          <Skeleton count={6} />
        </Card>
      </>
    );
  if (q.isError || !data)
    return (
      <>
        {!embedded && <PageHeader title="Credenciamento de cobranças" />}
        <ErrorCard
          title="Não foi possível carregar a conta."
          error={q.error}
          onRetry={() => void q.refetch()}
        />
      </>
    );

  const modal = connecting && (
    <ChargeConnectModal
      provider={connecting}
      accountId={id}
      replacing={data.enabled}
      onClose={() => setConnecting(null)}
    />
  );
  const frame = (content: ReactNode) => (
    // Embutido, alinha à esquerda com o título do painel (a página centraliza o formulário).
    <div className={embedded ? 'stack w-full max-w-[var(--size-form-w)]' : 'stack page-form'}>
      {!embedded && (
        <PageHeader
          title={data.enabled ? `Credenciamento ${label}` : 'Credenciamento de cobranças'}
          subtitle={`Conta financeira: ${data.accountName}`}
        />
      )}
      {content}
      {!canEdit && (
        <Banner tone="gray">
          Somente administradores com acesso ao financeiro podem alterar o credenciamento.
        </Banner>
      )}
      {modal}
    </div>
  );

  if (!data.enabled) {
    const options: ChargeProviderKey[] = only ? [only] : ['ASAAS', 'EFI'];
    return frame(
      <Card>
        <div className="flex flex-wrap items-center gap-4">
          <div className="min-w-0 flex-1 basis-60">
            <p className="m-0 font-medium">Esta conta ainda não emite cobranças</p>
            <p className="m-0 text-sm text-muted-foreground">
              Conecte a conta do escritório {only ? `no ${CHARGE_PROVIDER_LABEL[only]}` : 'num provedor'} para
              emitir boletos e Pix.
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              {options.map((option) => (
                <Button
                  key={option}
                  variant={only ? 'default' : 'outline'}
                  onClick={() => setConnecting(option)}
                >
                  Conectar o {CHARGE_PROVIDER_LABEL[option]}
                </Button>
              ))}
            </div>
          )}
        </div>
      </Card>,
    );
  }

  const discountError = (name: 'value' | 'dueDateLimitDays') =>
    fieldError(form.formState.errors, `discount.${name}`);
  const settingsFields = (
    <>
      <FormRow cols={3}>
        <Field label="Multa por atraso (%)" error={form.formState.errors.finePct?.message} htmlFor="as-fine">
          <TextInput
            id="as-fine"
            type="number"
            step="0.01"
            min={0}
            max={10}
            disabled={!canEdit}
            {...form.register('finePct')}
          />
        </Field>
        <Field
          label="Juros ao mês (%)"
          error={form.formState.errors.interestPct?.message}
          htmlFor="as-int"
          hint={
            efi
              ? 'Até 9,9%. A Efí aplica juros diários: o valor é convertido (1% ao mês ≈ 0,033% ao dia).'
              : undefined
          }
        >
          <TextInput
            id="as-int"
            type="number"
            step="0.01"
            min={0}
            max={efi ? 9.9 : 10}
            disabled={!canEdit}
            {...form.register('interestPct')}
          />
        </Field>
        {efi && (
          <Field
            label="Dias para pagar após o vencimento"
            error={form.formState.errors.daysToWriteOff?.message}
            htmlFor="as-wo"
            hint="De 0 a 120. Vazio usa o padrão da Efí."
          >
            <TextInput
              id="as-wo"
              type="number"
              min={0}
              max={120}
              disabled={!canEdit}
              {...form.register('daysToWriteOff', {
                setValueAs: (v) => (v === '' || v === null || v === undefined ? null : Number(v)),
              })}
            />
          </Field>
        )}
      </FormRow>
      <Controller
        control={form.control}
        name="discount"
        render={({ field }) => (
          <div className="stack-sm">
            <Switch
              checked={!!field.value}
              disabled={!canEdit}
              onChange={(v) =>
                field.onChange(v ? { value: 5, type: 'PERCENTAGE', dueDateLimitDays: 0 } : null)
              }
              label="Desconto para pagamento antecipado"
            />
            {field.value && (
              <FormRow cols={3}>
                <Field label="Desconto" error={discountError('value')}>
                  <AdjustInput
                    fixed={field.value.type === 'FIXED'}
                    aria-label="Valor do desconto"
                    disabled={!canEdit}
                    invalid={!!discountError('value')}
                    value={field.value.value === '' ? null : String(field.value.value ?? '')}
                    onChange={(v) => field.onChange({ ...field.value, value: v ?? '' })}
                  />
                </Field>
                <Field label="Tipo">
                  <Select
                    aria-label="Tipo de desconto"
                    disabled={!canEdit}
                    value={field.value.type ?? 'PERCENTAGE'}
                    onChange={(e) => field.onChange({ ...field.value, type: e.target.value })}
                    options={[
                      { value: 'PERCENTAGE', label: 'Percentual (%)' },
                      { value: 'FIXED', label: 'Valor fixo (R$)' },
                    ]}
                  />
                </Field>
                <Field label="Dias antes do vencimento" error={discountError('dueDateLimitDays')}>
                  <TextInput
                    aria-label="Dias antes do vencimento"
                    type="number"
                    min={0}
                    max={60}
                    disabled={!canEdit}
                    invalid={!!discountError('dueDateLimitDays')}
                    value={String(field.value.dueDateLimitDays ?? 0)}
                    onChange={(e) => field.onChange({ ...field.value, dueDateLimitDays: e.target.value })}
                  />
                </Field>
              </FormRow>
            )}
          </div>
        )}
      />
      <Field
        label={
          efi
            ? 'Instruções (vão na descrição e nas linhas do boleto)'
            : 'Instruções (vão na descrição da cobrança)'
        }
        counter={{ value: (form.watch('instructions') ?? '').length, max: 500 }}
        htmlFor="as-ins"
      >
        <Textarea id="as-ins" maxLength={500} disabled={!canEdit} {...form.register('instructions')} />
      </Field>
      {!efi && (
        <>
          <Controller
            control={form.control}
            name="notifyPayer"
            render={({ field }) => (
              <Switch
                checked={!!field.value}
                disabled={!canEdit}
                onChange={field.onChange}
                label="Asaas envia notificações ao cliente"
              />
            )}
          />
          <Controller
            control={form.control}
            name="registerFees"
            render={({ field }) => (
              <Switch
                checked={field.value !== false}
                disabled={!canEdit}
                onChange={field.onChange}
                label='Registrar tarifa do Asaas como saída ("Tarifas Bancárias")'
              />
            )}
          />
        </>
      )}
    </>
  );

  const efiNotice = (
    <p style={{ marginTop: 0 }}>
      A Efí não usa webhook cadastrado na conta: cada cobrança emitida pelo Orvya informa a URL de
      notificação, e o Orvya consulta a Efí a cada aviso para dar baixa nos boletos pagos. Não há nada a
      cadastrar no painel da Efí.
    </p>
  );

  return frame(
    <>
      <Card
        title={`Conta credenciada no ${label}`}
        icon={<Icon name="check-circle" />}
        action={
          canEdit ? (
            <div className="row">
              <Button variant="outline" size="sm" onClick={() => setConnecting(provider)}>
                {efi ? 'Trocar credenciais' : 'Trocar chave'}
              </Button>
              <Button
                variant="destructive"
                size="sm"
                loading={disconnect.isPending}
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Remover credenciamento?',
                    message: `As cobranças já emitidas continuam válidas no ${label}, mas o Orvya deixa de receber os pagamentos: enquanto a conta estiver sem credenciamento, dê a baixa à mão. Se você credenciar a mesma conta de novo, a baixa automática volta, também para as cobranças já emitidas.`,
                    confirmLabel: 'Remover credenciamento',
                    danger: true,
                  });
                  if (ok) disconnect.mutate();
                }}
              >
                Remover credenciamento
              </Button>
            </div>
          ) : undefined
        }
      >
        <DescriptionList
          items={[
            ['Provedor', label],
            ['Ambiente', data.environment ? chargeEnvironmentLabel(provider, data.environment) : '—'],
            [
              efi ? 'Client_Id' : 'Chave de API',
              data.environment === 'SIMULATED' ? 'Não se aplica (modo simulado)' : data.keyMasked,
            ],
            ...(!efi ? ([['Wallet', data.walletId]] as [string, string | null][]) : []),
            [
              'Situação',
              data.status ? ((efi ? EFI_STATUS_LABEL : STATUS_LABEL)[data.status] ?? data.status) : '—',
            ],
            ['Credenciada em', dateTime(data.credentialedAt)],
            [
              'Último evento recebido',
              data.lastEventAt ? dateTime(data.lastEventAt) : 'Nenhum evento recebido ainda',
            ],
          ]}
        />
        {data.environment === 'SIMULATED' && (
          <Banner tone="info">
            Modo simulado: os boletos e PIX emitidos são fictícios e o pagamento pode ser simulado na própria
            cobrança.
          </Banner>
        )}
      </Card>

      {efi && data.environment !== 'SIMULATED' && (
        <EfiCertificateCard accountId={data.accountId} canEdit={canEdit} />
      )}

      <Card title="Padrões de cobrança" icon={<Icon name="sliders-h" />}>
        <form className="stack-sm" onSubmit={(e) => e.preventDefault()}>
          {settingsFields}
          {canEdit && (
            <div className="form-actions" style={{ marginTop: 'var(--space-4)' }}>
              <Button
                variant="cancel"
                disabled={saveSettings.isPending}
                onClick={() =>
                  editor.close(() => {
                    editor.hydrate();
                    form.reset();
                  })
                }
              >
                Cancelar
              </Button>
              <Button
                loading={saveSettings.isPending}
                onClick={form.handleSubmit((v) => saveSettings.mutate(v), onInvalid(toast))}
              >
                Salvar padrões
              </Button>
            </div>
          )}
        </form>
      </Card>

      <Card title={efi ? 'Notificações' : 'Webhook'} icon={<Icon name={efi ? 'bell' : 'webhooks-logo'} />}>
        {efi ? (
          efiNotice
        ) : (
          <>
            <p style={{ marginTop: 0 }}>
              O Orvya cadastra automaticamente o webhook na sua conta Asaas para receber as baixas de boletos
              e PIX.
            </p>
            <div className="row" style={{ flexWrap: 'nowrap' }}>
              <code style={{ wordBreak: 'break-all', padding: 'var(--space-3)', flex: 1 }}>
                {data.webhookUrl}
              </code>
              <CopyButton text={data.webhookUrl} message="Endereço copiado." />
            </div>
            <div className="row" style={{ marginTop: 'var(--space-4)' }}>
              <span>Status: {data.status ? (STATUS_LABEL[data.status] ?? data.status) : '—'}</span>
              {(data.status === 'WEBHOOK_PENDING' || data.status === 'ERROR') && canEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  loading={verify.isPending}
                  onClick={() => verify.mutate()}
                >
                  {data.status === 'ERROR' ? 'Verificar de novo' : 'Já cadastrei — verificar'}
                </Button>
              )}
            </div>
          </>
        )}
      </Card>
    </>,
  );
}
