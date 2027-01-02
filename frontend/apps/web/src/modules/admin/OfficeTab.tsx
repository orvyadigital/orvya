import { SettingsSave, SettingsSection, useFormSource } from '@/components/SettingsSection';
import { contentSignature, useEditorGuard } from '@/lib/useEditorGuard';
import { ErrorCard } from '@/components/ErrorCard';
import { useRef, useState, useId } from 'react';
import { Input as FileInput } from '@orvya/ui/shadcn/input';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Icon,
  Button,
  CircleIconButton,
  Checkbox,
  Field,
  FormRow,
  MaskedInput,
  Select,
  Skeleton,
  TextInput,
  useConfirm,
  useToast,
} from '@orvya/ui';
import { officeSchema, onlyDigits, UFS } from '@orvya/shared';
import type { z } from 'zod';
import { api, errorMessage, fileErrorMessage } from '@/lib/api';
import { useRefreshMe } from '@/lib/auth';
import { applyApiErrors, fieldError, onInvalid } from '@/lib/forms';
import { useIaName } from '@/modules/captain/brand';

interface Office {
  id: string;
  name: string;
  document: string | null;
  oabNumber: string | null;
  ccm: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  address: {
    zipCode?: string;
    street?: string;
    number?: string;
    district?: string;
    complement?: string | null;
    city?: string;
    state?: string;
    country?: string;
  } | null;
  /** Pode vir nulo em escritórios criados sem áreas de atuação. */
  practiceAreas: string[] | null;
  /** Logotipo enviado (${Logo_escritório}). A API anterior à 1.1.4 não envia o campo, e a linha do logotipo não aparece. */
  hasLogo?: boolean;
  /** Suspensão de 20/12 a 20/01 (CPC, art. 220) nas sugestões de prazo. Uma API anterior não envia o campo. */
  deadlineRecessSuspension?: boolean;
  /** Dias "Aguardando o cliente" no atendimento até avisar o responsável. Uma API anterior não envia o campo. */
  consultationWaitDays?: number;
}

const LOGO_MAX_BYTES = 1024 * 1024;
/**
 * Logotipo do escritório, no começo dos dados: a imagem pequena com Trocar e Remover ao lado. Não depende do Salvar. Entra no
 * lugar de ${Logo_escritório} nos modelos em Word.
 */
function OfficeLogo({ hasLogo }: { hasLogo: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(() => Date.now());
  const upload = useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append('file', file);
      return api.upload('/office/logo', body);
    },
    onMutate: () => toast.loading('Enviando logotipo…'),
    onSuccess: (_r, _v, id) => {
      toast.success('Logotipo atualizado.', { id });
      setVersion(Date.now());
      qc.invalidateQueries({ queryKey: ['office'] });
    },
    // A mensagem do servidor vem no campo `file` (formato ou tamanho da imagem).
    onError: (e, _v, id) => toast.error(fileErrorMessage(e), { id }),
  });
  const remove = useMutation({
    mutationFn: () => api.del('/office/logo'),
    onMutate: () => toast.loading('Removendo logotipo…'),
    onSuccess: (_r, _v, id) => {
      toast.success('Logotipo removido.', { id });
      qc.invalidateQueries({ queryKey: ['office'] });
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  const pick = () => fileRef.current?.click();
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {hasLogo ? (
        <>
          <img
            src={`/api/v1/office/logo?v=${version}`}
            alt="Logotipo do escritório"
            className="box-border h-10 max-w-44 min-w-0 rounded-md border border-border bg-white object-contain px-2 py-1"
          />
          <CircleIconButton size="icon-xs" label="Trocar logotipo" loading={upload.isPending} onClick={pick}>
            <Icon name="upload" />
          </CircleIconButton>
          <CircleIconButton
            size="icon-xs"
            label="Remover logotipo"
            loading={remove.isPending}
            onClick={async () => {
              if (
                await confirm({
                  title: 'Remover logotipo',
                  message: 'Os próximos documentos saem sem o logotipo. Os já gerados não mudam.',
                  confirmLabel: 'Remover',
                  danger: true,
                })
              )
                remove.mutate();
            }}
          >
            <Icon name="trash-alt" />
          </CircleIconButton>
        </>
      ) : (
        <>
          <Button variant="outline" size="xs" loading={upload.isPending} onClick={pick}>
            Enviar logotipo
          </Button>
        </>
      )}
      <FileInput
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/gif"
        hidden
        aria-label="Arquivo do logotipo"
        onChange={(ev) => {
          const file = ev.target.files?.[0];
          if (file && (!/^image\/(png|jpeg|gif)$/.test(file.type) || file.size > LOGO_MAX_BYTES))
            toast.error('Escolha uma imagem PNG, JPG ou GIF de até 1 MB.');
          else if (file) upload.mutate(file);
          ev.target.value = '';
        }}
      />
    </div>
  );
}

/** Configurações › Geral: os dados do escritório, editados na própria página, e a limpeza da conta. */
export default function OfficeTab() {
  const office = useQuery({
    queryKey: ['office'],
    queryFn: ({ signal }: { signal: AbortSignal }) => api.get<Office>('/office', undefined, { signal }),
  });
  const { source, dirty, version, reset } = useFormSource(office.data);
  if (office.isError && !office.data)
    return <ErrorCard error={office.error} onRetry={() => office.refetch()} />;
  return (
    <div className="flex flex-col gap-4">
      {source ? (
        <OfficeForm
          key={version}
          office={source}
          hasLogo={office.data?.hasLogo}
          onDirty={(value) => {
            dirty.current = value;
          }}
          onDiscard={reset}
        />
      ) : (
        <Skeleton count={3} height={180} />
      )}
      <DangerZone office={office.data} />
    </div>
  );
}

/** O que não tem volta: limpar o financeiro ou a conta inteira. */
function DangerZone({ office: o }: { office?: Office }) {
  const ia = useIaName();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const cleanup = useMutation({
    mutationFn: (kind: 'financial' | 'account') =>
      api.post<Record<string, number>>(`/office/maintenance/cleanup-${kind}`, {
        confirm: kind === 'financial' ? 'LIMPAR' : o?.name,
      }),
    onMutate: (kind) =>
      toast.loading(
        kind === 'financial' ? 'Removendo os dados do financeiro…' : 'Limpando os dados da conta…',
      ),
    onSuccess: (_r, kind, id) => {
      toast.success(
        kind === 'financial'
          ? 'Os dados do financeiro foram removidos.'
          : 'A limpeza da conta foi concluída.',
        { id },
      );
      qc.invalidateQueries();
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });

  return (
    <SettingsSection
      id="perigo"
      title="Zona de perigo"
      description="Exclui dados do escritório para sempre. Exporte antes o que quiser guardar."
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0 [&_p]:mt-0.5 [&_p]:mb-0 [&_p]:text-sm [&_p]:text-muted-foreground">
        <div className="min-w-0 flex-1 basis-64">
          <div className="text-sm font-medium">Financeiro</div>
          <p>Exclui lançamentos, transferências e faturas.</p>
        </div>
        <Button
          variant="destructive"
          className="ml-auto"
          disabled={!o}
          loading={cleanup.isPending && cleanup.variables === 'financial'}
          onClick={async () => {
            if (
              await confirm({
                title: 'Limpar dados do financeiro',
                message:
                  'Contas e categorias ficam. Esta ação é irreversível e será registrada na auditoria.',
                warning:
                  'Todos os lançamentos, transferências e faturas serão excluídos. Os honorários que estavam em fatura voltam para "A faturar" e as despesas, para "A reembolsar", inclusive os já recebidos e as já reembolsadas.',
                typeToConfirm: 'LIMPAR',
                confirmLabel: 'Limpar dados',
                danger: true,
              })
            )
              cleanup.mutate('financial');
          }}
        >
          Limpar dados do financeiro
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0 [&_p]:mt-0.5 [&_p]:mb-0 [&_p]:text-sm [&_p]:text-muted-foreground">
        <div className="min-w-0 flex-1 basis-64">
          <div className="text-sm font-medium">Conta inteira</div>
          <p>Exclui todos os registros. Usuários e configurações ficam.</p>
        </div>
        <Button
          variant="destructive"
          className="ml-auto"
          disabled={!o}
          loading={cleanup.isPending && cleanup.variables === 'account'}
          onClick={async () => {
            if (
              await confirm({
                title: 'Limpeza de conta',
                message: `Processos, contatos, atividades, atendimentos, publicações, documentos, envelopes, cálculos, conversas do ${ia} e o financeiro serão excluídos definitivamente. Usuários, equipes, modelos e configurações ficam. Esta ação é irreversível e será registrada na auditoria.`,
                warning:
                  'Recomendamos exportar seus dados antes de continuar. As cobranças no provedor e os envelopes no ODSign continuam lá, e as cobranças voltam a aparecer enquanto a conta financeira estiver conectada.',
                typeToConfirm: o!.name,
                confirmLabel: 'Limpar a conta',
                danger: true,
              })
            )
              cleanup.mutate('account');
          }}
        >
          Limpar toda a conta
        </Button>
      </div>
    </SettingsSection>
  );
}

type OfficeFV = z.input<typeof officeSchema> & { areasText?: string };

/**
 * O PUT /office troca todos os dados: o campo que a pessoa não mudou, e outro administrador gravou com o formulário
 * aberto, vai como está agora. Com o valor da abertura, salvar desfaria a alteração dele.
 */
function withNewerFields(body: object, opened: object, now: object) {
  const [mine, before, current] = [body, opened, now] as Record<string, unknown>[];
  const same = (a: unknown, b: unknown) => contentSignature(a) === contentSignature(b);
  const newer = Object.keys(mine).filter(
    (key) => same(mine[key], before[key]) && !same(current[key], before[key]),
  );
  return { ...mine, ...Object.fromEntries(newer.map((key) => [key, current[key]])) };
}

function OfficeForm({
  office,
  hasLogo,
  onDirty,
  onDiscard,
}: {
  office: Office;
  hasLogo?: boolean;
  onDirty: (dirty: boolean) => void;
  onDiscard: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const refreshMe = useRefreshMe();
  const a = office.address ?? {};
  const [addr, setAddr] = useState({
    zipCode: a.zipCode ?? '',
    street: a.street ?? '',
    number: a.number ?? '',
    district: a.district ?? '',
    complement: a.complement ?? '',
    city: a.city ?? '',
    state: a.state ?? '',
    country: a.country ?? 'Brasil',
  });
  const [areas, setAreas] = useState((office.practiceAreas ?? []).join(', '));
  const [suspension, setSuspension] = useState(office.deadlineRecessSuspension ?? true);
  const [waitDays, setWaitDays] = useState(String(office.consultationWaitDays ?? 3));
  const waitDaysValue = Number(waitDays);
  const waitDaysError =
    typeof office.consultationWaitDays === 'number' &&
    (!Number.isInteger(waitDaysValue) || waitDaysValue < 1 || waitDaysValue > 90)
      ? 'Informe de 1 a 90 dias'
      : undefined;
  const { register, control, handleSubmit, setError, formState, watch } = useForm<OfficeFV>({
    resolver: zodResolver(officeSchema),
    defaultValues: {
      name: office.name,
      document: office.document ?? '',
      oabNumber: office.oabNumber ?? '',
      ccm: office.ccm ?? '',
      email: office.email ?? '',
      phone: office.phone ?? '',
      website: office.website ?? '',
    },
  });
  const save = useMutation({
    mutationFn: async (v: OfficeFV) => {
      const hasAddr = Object.entries(addr).some(([k, x]) => k !== 'country' && x.trim());
      const body = {
        ...v,
        address: hasAddr ? { type: 'BUSINESS', ...addr } : null,
        practiceAreas: areas
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
        ...(typeof office.deadlineRecessSuspension === 'boolean'
          ? { deadlineRecessSuspension: suspension }
          : {}),
        ...(typeof office.consultationWaitDays === 'number' ? { consultationWaitDays: waitDaysValue } : {}),
      };
      return api.put('/office', withNewerFields(body, office, await api.get<Office>('/office')));
    },
    onMutate: () => toast.loading('Salvando dados do escritório…'),
    onSuccess: (_r, _v, id) => {
      toast.success('Dados do escritório atualizados.', { id });
      qc.invalidateQueries({ queryKey: ['office'] });
      refreshMe();
      editor.commit();
    },
    onError: (e, _v, id) => applyApiErrors(e, setError, toast, id),
  });
  const editor = useEditorGuard({ values: watch(), addr, areas, suspension, waitDays }, save.isPending);
  onDirty(editor.dirty);
  const err = (p: string) => fieldError(formState.errors, p);
  const addrErr = (k: string) => fieldError(formState.errors, `address.${k}`);
  const addressField = (key: 'street' | 'number' | 'district' | 'city', label: string) => (
    <Field label={label} error={addrErr(key)}>
      <TextInput
        aria-label={label}
        value={addr[key]}
        onChange={(e) => setAddr({ ...addr, [key]: e.target.value })}
        invalid={!!addrErr(key)}
      />
    </Field>
  );
  const onCep = async (v: string) => {
    setAddr((x) => ({ ...x, zipCode: v }));
    const d = onlyDigits(v);
    if (d.length !== 8) return;
    try {
      const j = await (await fetch(`https://viacep.com.br/ws/${d}/json/`)).json();
      if (!j.erro)
        setAddr((x) =>
          onlyDigits(x.zipCode ?? '') !== d
            ? x
            : {
                ...x,
                street: x.street || j.logradouro || '',
                district: x.district || j.bairro || '',
                city: x.city || j.localidade || '',
                state: x.state || j.uf || '',
              },
        );
    } catch {
      /* falha silenciosa */
    }
  };
  const submit = handleSubmit((v) => {
    if (waitDaysError) return toast.error(waitDaysError);
    save.mutate(v);
  }, onInvalid(toast));
  const formId = useId();
  return (
    <>
      <SettingsSave
        form={formId}
        dirty={editor.dirty}
        loading={save.isPending}
        onDiscard={() => editor.close(onDiscard)}
      />
      <form id={formId} className="flex flex-col gap-4" onSubmit={submit}>
        <SettingsSection
          id="dados"
          title="Dados do escritório"
          description="Saem nos documentos, nas faturas e no portal do cliente."
        >
          <div className="stack-sm">
            {typeof hasLogo === 'boolean' && (
              <Field label="Logotipo">
                <OfficeLogo hasLogo={hasLogo} />
              </Field>
            )}
            <FormRow>
              <Field label="Nome" required htmlFor="o-name" error={err('name')}>
                <TextInput id="o-name" {...register('name')} invalid={!!err('name')} />
              </Field>
              <Field label="CPF/CNPJ" htmlFor="o-doc" error={err('document')}>
                <Controller
                  control={control}
                  name="document"
                  render={({ field }) => (
                    <MaskedInput
                      id="o-doc"
                      mask="cpfCnpj"
                      value={field.value ?? ''}
                      onChange={field.onChange}
                      invalid={!!err('document')}
                    />
                  )}
                />
              </Field>
              <Field label="OAB" htmlFor="o-oab">
                <TextInput id="o-oab" {...register('oabNumber')} placeholder="Ex.: SP 123.456" />
              </Field>
              <Field label="CCM" htmlFor="o-ccm">
                <TextInput id="o-ccm" {...register('ccm')} />
              </Field>
              <Field label="Área de atuação" htmlFor="o-areas">
                <TextInput
                  id="o-areas"
                  value={areas}
                  onChange={(e) => setAreas(e.target.value)}
                  placeholder="Cível, Trabalhista"
                />
              </Field>
            </FormRow>
          </div>
        </SettingsSection>
        <SettingsSection id="contato" title="Contato" description="Como os clientes falam com o escritório.">
          <FormRow>
            <Field label="Telefone" htmlFor="o-phone">
              <Controller
                control={control}
                name="phone"
                render={({ field }) => (
                  <MaskedInput
                    id="o-phone"
                    mask="phone"
                    value={field.value ?? ''}
                    onChange={field.onChange}
                  />
                )}
              />
            </Field>
            <Field label="Email" htmlFor="o-email" error={err('email')}>
              <TextInput id="o-email" type="email" {...register('email')} invalid={!!err('email')} />
            </Field>
            <Field label="Site" htmlFor="o-site">
              <TextInput id="o-site" {...register('website')} />
            </Field>
          </FormRow>
        </SettingsSection>
        <SettingsSection
          id="endereco"
          title="Endereço"
          description="Com o CEP, a rua, o bairro e a cidade vêm preenchidos."
        >
          <FormRow>
            <Field label="CEP" error={addrErr('zipCode')}>
              <MaskedInput
                aria-label="CEP"
                mask="cep"
                value={addr.zipCode}
                onChange={onCep}
                invalid={!!addrErr('zipCode')}
              />
            </Field>
            {addressField('street', 'Rua')}
            {addressField('number', 'Número')}
            {addressField('district', 'Bairro')}
            <Field label="Complemento">
              <TextInput
                aria-label="Complemento"
                value={addr.complement}
                onChange={(e) => setAddr({ ...addr, complement: e.target.value })}
              />
            </Field>
            {addressField('city', 'Cidade')}
            <Field label="Estado" error={addrErr('state')}>
              <Select
                aria-label="Estado"
                value={addr.state}
                onChange={(e) => setAddr({ ...addr, state: e.target.value })}
                options={UFS.map((u) => ({ value: u, label: u }))}
                placeholder="UF"
                invalid={!!addrErr('state')}
              />
            </Field>
            <Field label="País" error={addrErr('country')}>
              <TextInput
                aria-label="País"
                value={addr.country}
                onChange={(e) => setAddr({ ...addr, country: e.target.value })}
              />
            </Field>
          </FormRow>
        </SettingsSection>
        {(typeof office.deadlineRecessSuspension === 'boolean' ||
          typeof office.consultationWaitDays === 'number') && (
          <SettingsSection
            id="prazos"
            title="Prazos e atendimentos"
            description="O que o Orvya considera ao sugerir prazos e avisar o responsável."
          >
            <div className="stack-sm">
              {typeof office.deadlineRecessSuspension === 'boolean' && (
                <Field label="Prazos no fim do ano">
                  <Checkbox
                    label="Suspender de 20/12 a 20/01 (CPC, art. 220)"
                    checked={suspension}
                    onCheckedChange={(checked) => setSuspension(checked === true)}
                  />
                </Field>
              )}
              {typeof office.consultationWaitDays === 'number' && (
                <Field
                  label="Atendimento aguardando o cliente"
                  htmlFor="o-wait-days"
                  error={waitDaysError}
                  hint="Dias sem retorno do cliente até avisar o responsável. Nada é enviado ao cliente."
                >
                  <TextInput
                    id="o-wait-days"
                    type="number"
                    min={1}
                    max={90}
                    inputMode="numeric"
                    className="max-w-28"
                    value={waitDays}
                    invalid={!!waitDaysError}
                    onChange={(e) => setWaitDays(e.target.value)}
                  />
                </Field>
              )}
            </div>
          </SettingsSection>
        )}
      </form>
    </>
  );
}
