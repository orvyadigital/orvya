import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banner,
  Button,
  Card,
  CopyButton,
  Field,
  FormRow,
  FormStack,
  Modal,
  MoneyInput,
  PercentInput,
  Select,
  Skeleton,
  Switch,
  TextInput,
  useConfirm,
  useToast,
} from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { ErrorCard } from '@/components/ErrorCard';
import {
  AGREEMENTS_KEY,
  SETTINGS_KEY,
  useCanDecide,
  type AgreementSettings,
  type Authorization,
} from './api';
import { AuthorizationItem } from './AuthorizationItem';

const FIELDS = [
  'inboxId',
  'maxInstallments',
  'minInstallment',
  'surchargePct',
  'roundTo',
  'firstDueDays',
  'templateId',
  'accountId',
  'titleItemId',
  'responsibleId',
  'responsibleTeamId',
  'webhookUrl',
] as const;
type Draft = Pick<AgreementSettings, (typeof FIELDS)[number]>;

function Requests() {
  const requests = useQuery({
    queryKey: [...AGREEMENTS_KEY, 'pending'],
    queryFn: () => api.get<Authorization[]>('/agreements/authorizations'),
  });
  return (
    <Card title="Pedidos de autorização">
      {requests.isLoading ? (
        <Skeleton count={2} />
      ) : requests.isError ? (
        <ErrorCard error={requests.error} onRetry={() => requests.refetch()} />
      ) : requests.data?.length ? (
        <ul className="m-0 list-none divide-y divide-border p-0">
          {requests.data.map((a) => (
            <AuthorizationItem key={a.id} item={a} canDecide />
          ))}
        </ul>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">Nenhum pedido esperando decisão.</p>
      )}
    </Card>
  );
}

function SettingsForm({ settings: s }: { settings: AgreementSettings }) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Partial<Draft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [shown, setShown] = useState<{ title: string; value: string; hint: string } | null>(null);
  const v: Draft = { ...s, ...draft };
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => ({ ...e, [key]: '' }));
  };
  const apply = (data: AgreementSettings) => qc.setQueryData(SETTINGS_KEY, data);
  const save = useMutation({
    mutationFn: (body: Partial<Draft> & { writesEnabled?: boolean }) =>
      api.patch<AgreementSettings>('/agreements/settings', body),
    onSuccess: (data, body) => {
      apply(data);
      if (body.writesEnabled === undefined) setDraft({});
      toast.success('Configuração salva.');
    },
    onError: (e) => {
      if (e instanceof ApiError) setErrors(e.fieldErrors);
      toast.error(errorMessage(e));
    },
  });
  const createKey = useMutation({
    mutationFn: () => api.post<{ key: string }>('/agreements/settings/key'),
    onSuccess: ({ key }) => {
      void qc.invalidateQueries({ queryKey: SETTINGS_KEY });
      setShown({
        title: 'Chave do atendimento',
        value: key,
        hint: 'Copie agora e guarde no sistema de atendimento. Ela não aparece de novo.',
      });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const revokeKey = useMutation({
    mutationFn: () => api.del<AgreementSettings>('/agreements/settings/key'),
    onSuccess: (data) => {
      apply(data);
      toast.success('Chave revogada.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const createSecret = useMutation({
    mutationFn: () => api.post<{ secret: string }>('/agreements/settings/webhook-secret'),
    onSuccess: ({ secret }) => {
      void qc.invalidateQueries({ queryKey: SETTINGS_KEY });
      setShown({
        title: 'Segredo dos avisos',
        value: secret,
        hint: 'Copie agora e guarde no sistema de atendimento, que confere com ele a assinatura dos avisos. Ele não aparece de novo.',
      });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const renew = async (kind: 'key' | 'secret') => {
    const replaces = kind === 'key' ? s.hasKey : s.hasWebhookSecret;
    if (
      replaces &&
      !(await confirm({
        title: kind === 'key' ? 'Gerar outra chave?' : 'Gerar outro segredo?',
        message:
          kind === 'key'
            ? 'A chave atual para de funcionar na hora, até o sistema de atendimento receber a nova.'
            : 'O sistema de atendimento vai recusar os avisos até receber o segredo novo.',
        confirmLabel: 'Gerar',
        danger: true,
      }))
    )
      return;
    if (kind === 'key') createKey.mutate();
    else createSecret.mutate();
  };
  const revoke = async () => {
    if (
      await confirm({
        title: 'Revogar a chave?',
        message: 'O assistente perde na hora o acesso às ferramentas de acordo. As outras não mudam.',
        confirmLabel: 'Revogar',
        danger: true,
      })
    )
      revokeKey.mutate();
  };
  const toggle = async (on: boolean) => {
    if (
      on &&
      !(await confirm({
        title: 'Ligar os acordos pelo WhatsApp?',
        message:
          'O assistente passa a gerar termos, enviar para assinatura e emitir boletos sozinho, dentro das regras abaixo.',
        confirmLabel: 'Ligar',
      }))
    )
      return;
    save.mutate({ writesEnabled: on });
  };
  const choice = (
    key: 'templateId' | 'accountId' | 'titleItemId',
    label: string,
    options: { id: string; name: string }[],
  ) => (
    <Field label={label} htmlFor={`agreements-${key}`} error={errors[key]}>
      <Select
        id={`agreements-${key}`}
        value={v[key] ?? ''}
        placeholder="Escolha"
        onChange={(e) => set(key, e.target.value || null)}
        options={options.map((o) => ({ value: o.id, label: o.name }))}
      />
    </Field>
  );
  const number = (key: 'maxInstallments' | 'firstDueDays', label: string) => (
    <Field label={label} htmlFor={`agreements-${key}`} error={errors[key]}>
      <TextInput
        id={`agreements-${key}`}
        type="number"
        min={1}
        value={String(v[key])}
        onChange={(e) => set(key, e.target.value as unknown as number)}
      />
    </Field>
  );
  const dirty = FIELDS.some((k) => k in draft && String(draft[k] ?? '') !== String(s[k] ?? ''));
  return (
    <>
      <Card title="Funcionamento">
        <FormStack>
          <Switch
            checked={s.writesEnabled}
            disabled={save.isPending || dirty}
            onChange={toggle}
            label="Assistente faz acordos, envia para assinatura e emite boletos"
          />
          <p className="m-0 text-sm text-muted-foreground">
            Desligado, o assistente só consulta, e os acordos em curso esperam ligar de novo para seguir.
          </p>
          {s.pending.length > 0 && (
            <Banner tone="warning" title="Falta configurar">
              <ul className="m-0 list-disc pl-5">
                {s.pending.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </Banner>
          )}
        </FormStack>
      </Card>
      <Card title="Regras do acordo">
        <FormStack>
          <FormRow cols={3}>
            {number('maxInstallments', 'Máximo de parcelas')}
            <Field label="Parcela mínima" htmlFor="agreements-minInstallment" error={errors.minInstallment}>
              <MoneyInput
                id="agreements-minInstallment"
                value={v.minInstallment}
                onChange={(x) => set('minInstallment', x ?? '')}
              />
            </Field>
            {number('firstDueDays', 'Dias até a primeira parcela')}
          </FormRow>
          <FormRow cols={3}>
            <Field
              label="Acréscimo no parcelado"
              htmlFor="agreements-surchargePct"
              error={errors.surchargePct}
            >
              <PercentInput
                id="agreements-surchargePct"
                value={v.surchargePct}
                onChange={(x) => set('surchargePct', x ?? '')}
              />
            </Field>
            <Field
              label="Arredondar parcela para múltiplo de"
              htmlFor="agreements-roundTo"
              error={errors.roundTo}
            >
              <MoneyInput
                id="agreements-roundTo"
                value={v.roundTo}
                onChange={(x) => set('roundTo', x ?? '')}
              />
            </Field>
          </FormRow>
        </FormStack>
      </Card>
      <Card title="Cadastros usados">
        <FormStack>
          <FormRow>
            {choice('templateId', 'Modelo do termo', s.options.templates)}
            {choice('accountId', 'Conta que emite os boletos', s.options.accounts)}
            {choice('titleItemId', 'Título da tarefa', s.options.titles)}
            <Field
              label="Responsável pela tarefa"
              htmlFor="agreements-responsible"
              error={errors.responsibleId || errors.responsibleTeamId}
              hint="Pessoa ou equipe. Também recebe os avisos quando algo precisa de alguém do escritório."
            >
              <Select
                id="agreements-responsible"
                value={
                  v.responsibleTeamId
                    ? `team:${v.responsibleTeamId}`
                    : v.responsibleId
                      ? `user:${v.responsibleId}`
                      : ''
                }
                placeholder="Escolha"
                onChange={(e) => {
                  const [kind, id] = e.target.value.split(':');
                  set('responsibleId', kind === 'user' ? id : null);
                  set('responsibleTeamId', kind === 'team' ? id : null);
                }}
                options={[
                  ...s.options.teams.map((t) => ({ value: `team:${t.id}`, label: `Equipe ${t.name}` })),
                  ...s.options.members.map((m) => ({ value: `user:${m.id}`, label: m.name })),
                ]}
              />
            </Field>
          </FormRow>
        </FormStack>
      </Card>
      <Card title="Ligação com o atendimento">
        <FormStack>
          <FormRow>
            <Field label="Número da caixa de entrada" htmlFor="agreements-inboxId" error={errors.inboxId}>
              <TextInput
                id="agreements-inboxId"
                inputMode="numeric"
                value={v.inboxId ?? ''}
                onChange={(e) => set('inboxId', e.target.value || null)}
              />
            </Field>
            <Field
              label="Endereço dos avisos"
              htmlFor="agreements-webhookUrl"
              error={errors.webhookUrl}
              hint="Vazio, nenhum aviso é enviado."
            >
              <TextInput
                id="agreements-webhookUrl"
                type="url"
                placeholder="https://"
                value={v.webhookUrl ?? ''}
                onChange={(e) => set('webhookUrl', e.target.value || null)}
              />
            </Field>
          </FormRow>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="mr-auto">
              {s.hasKey
                ? `Chave gerada em ${dateTime(s.keyCreatedAt)}`
                : 'Sem chave: o assistente não tem acesso.'}
            </span>
            {s.hasKey && (
              <Button size="sm" variant="outline" onClick={revoke} loading={revokeKey.isPending}>
                Revogar chave
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => renew('key')} loading={createKey.isPending}>
              {s.hasKey ? 'Gerar outra chave' : 'Gerar chave'}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="mr-auto">
              {s.hasWebhookSecret
                ? 'Os avisos são assinados com o segredo já gerado.'
                : 'Sem segredo: nenhum aviso é enviado.'}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => renew('secret')}
              loading={createSecret.isPending}
            >
              {s.hasWebhookSecret ? 'Gerar outro segredo' : 'Gerar segredo dos avisos'}
            </Button>
          </div>
        </FormStack>
      </Card>
      <div className="flex justify-end gap-2">
        {dirty && (
          <Button variant="outline" onClick={() => setDraft({})} disabled={save.isPending}>
            Descartar
          </Button>
        )}
        <Button
          onClick={() => save.mutate(draft)}
          loading={save.isPending && save.variables.writesEnabled === undefined}
          disabled={!dirty}
        >
          Salvar
        </Button>
      </div>
      {shown && (
        <Modal
          open
          dismissible={false}
          onClose={() => setShown(null)}
          size="medium"
          title={shown.title}
          description={shown.hint}
          footer={<Button onClick={() => setShown(null)}>Já copiei</Button>}
        >
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 text-sm break-all">{shown.value}</code>
            <CopyButton text={shown.value} />
          </div>
        </Modal>
      )}
    </>
  );
}

/** Acordos pelo WhatsApp em Integrações: pedidos para quem decide e configuração para administradores. */
export function AgreementsPanel() {
  const canDecide = useCanDecide();
  const admin = usePerms().can('admin.access');
  const settings = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => api.get<AgreementSettings>('/agreements/settings'),
    enabled: admin,
  });
  return (
    <div className="space-y-5">
      {canDecide && <Requests />}
      {admin &&
        (settings.data ? (
          <SettingsForm settings={settings.data} />
        ) : settings.isError ? (
          <ErrorCard error={settings.error} onRetry={() => settings.refetch()} />
        ) : (
          <Skeleton count={6} />
        ))}
    </div>
  );
}
