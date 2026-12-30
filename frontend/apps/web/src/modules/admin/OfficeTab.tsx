import { SectionAction } from '@/components/SectionAction';
import { useEditorGuard } from '@/lib/useEditorGuard';
import { ErrorCard } from '@/components/ErrorCard';
import { useRef, useState, useId, type ReactNode } from 'react';
import { Input as FileInput } from '@orvya/ui/shadcn/input';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Icon,
  Button,
  CircleIconButton,
  Card,
  Checkbox,
  DescriptionList,
  Field,
  FormRow,
  MaskedInput,
  Modal,
  Select,
  Skeleton,
  TextInput,
  useConfirm,
  useToast,
  ModalActions,
} from '@orvya/ui';
import { formatCpfCnpj, officeSchema, onlyDigits, UFS } from '@orvya/shared';
import type { z } from 'zod';
import { api, errorMessage, fileErrorMessage } from '@/lib/api';
import { useRefreshMe } from '@/lib/auth';
import { applyApiErrors, fieldError, onInvalid } from '@/lib/forms';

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
const addressText = (a: Office['address']) =>
  a && a.street
    ? [
        `${a.street}${a.number ? `, ${a.number}` : ''}${a.complement ? ` - ${a.complement}` : ''}`,
        a.district,
        [a.city, a.state].filter(Boolean).join('/'),
        a.zipCode ? `CEP ${a.zipCode}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : null;

const LOGO_MAX_BYTES = 1024 * 1024;
const LOGO_HINT = 'PNG, JPG ou GIF de até 1 MB, usado nos modelos em Word';
/**
 * Logotipo do escritório, na primeira linha dos dados (30/12/2026, pedido do dono; antes, um bloco só dele): a imagem
 * pequena com Trocar e Remover ao lado. Entra no lugar de ${Logo_escritório} nos modelos em Word.
 */
function OfficeLogo({ hasLogo }: { hasLogo: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const hintId = useId();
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
          <CircleIconButton
            size="icon-xs"
            label="Trocar logotipo"
            title={`Trocar logotipo (${LOGO_HINT})`}
            loading={upload.isPending}
            onClick={pick}
          >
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
          <Button
            variant="outline"
            size="xs"
            aria-describedby={hintId}
            loading={upload.isPending}
            onClick={pick}
          >
            Enviar logotipo
          </Button>
          <span id={hintId} className="text-xs text-muted-foreground">
            {LOGO_HINT}
          </span>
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

/** Admin › Escritório: dados do escritório, logotipo e manutenção de conta. */
export default function OfficeTab() {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const office = useQuery({
    queryKey: ['office'],
    queryFn: ({ signal }: { signal: AbortSignal }) => api.get<Office>('/office', undefined, { signal }),
  });
  const [editOffice, setEditOffice] = useState(false);

  const cleanup = useMutation({
    mutationFn: (kind: 'financial' | 'account') =>
      api.post<Record<string, number>>(`/office/maintenance/cleanup-${kind}`, {
        confirm: kind === 'financial' ? 'LIMPAR' : office.data?.name,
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

  if (office.isError && !office.data)
    return <ErrorCard error={office.error} onRetry={() => office.refetch()} />;
  const o = office.data;
  return (
    <>
      {/* Dois blocos na largura toda: os dados, com o logotipo na primeira linha, e a zona de perigo. */}
      <div className="grid gap-6">
        <Card
          title="Dados do escritório"
          icon={<Icon name="building" />}
          action={
            <SectionAction
              label="Editar dados do escritório"
              onClick={() => setEditOffice(true)}
              disabled={!o}
            />
          }
        >
          {/* Em duas colunas quando cabem, para o bloco ficar baixo. */}
          {!o ? (
            <Skeleton count={4} />
          ) : (
            <div className="grid gap-x-8 gap-y-1 md:gap-y-3 lg:grid-cols-2 lg:items-start">
              <DescriptionList
                items={[
                  ...(typeof o.hasLogo === 'boolean'
                    ? [
                        [
                          <span className="md:flex md:h-full md:items-center">Logotipo</span>,
                          <OfficeLogo hasLogo={o.hasLogo} />,
                        ] as [ReactNode, ReactNode],
                      ]
                    : []),
                  ['Nome', o.name],
                  ['Email', o.email],
                  ['Telefone', o.phone],
                  ['Endereço', addressText(o.address)],
                  ['Site', o.website],
                ]}
              />
              <DescriptionList
                items={[
                  ['CPF/CNPJ', o.document ? formatCpfCnpj(o.document) : null],
                  ['CCM', o.ccm],
                  ['OAB', o.oabNumber],
                  ['Área de atuação', o.practiceAreas?.length ? o.practiceAreas.join(', ') : null],
                  ...(typeof o.deadlineRecessSuspension === 'boolean'
                    ? [
                        [
                          'Prazos no fim do ano',
                          o.deadlineRecessSuspension ? 'Suspensos de 20/12 a 20/01' : 'Correm normalmente',
                        ] as [string, string],
                      ]
                    : []),
                  ...(typeof o.consultationWaitDays === 'number'
                    ? [
                        [
                          'Atendimento aguardando o cliente',
                          `Avisar o responsável após ${o.consultationWaitDays} ${o.consultationWaitDays === 1 ? 'dia' : 'dias'}`,
                        ] as [string, string],
                      ]
                    : []),
                ]}
              />
            </div>
          )}
        </Card>
        <Card title="Zona de perigo" icon={<Icon name="exclamation-triangle" />}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0 [&_p]:mt-0.5 [&_p]:mb-0 [&_p]:text-sm [&_p]:text-muted-foreground">
            <div className="min-w-0 flex-1 basis-64">
              <div className="text-sm font-normal">Financeiro</div>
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
              <div className="text-sm font-normal">Conta inteira</div>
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
                    message:
                      'Processos, contatos, atividades, atendimentos, publicações, documentos, envelopes, cálculos, conversas do Orvya IA e o financeiro serão excluídos definitivamente. Usuários, equipes, modelos e configurações ficam. Esta ação é irreversível e será registrada na auditoria.',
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
        </Card>
      </div>
      {editOffice && o && <OfficeModal office={o} onClose={() => setEditOffice(false)} />}
    </>
  );
}

type OfficeFV = z.input<typeof officeSchema> & { areasText?: string };

function OfficeModal({ office, onClose }: { office: Office; onClose: () => void }) {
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
    mutationFn: (v: OfficeFV) => {
      const hasAddr = Object.entries(addr).some(([k, x]) => k !== 'country' && x.trim());
      return api.put('/office', {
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
      });
    },
    onMutate: () => toast.loading('Salvando dados do escritório…'),
    onSuccess: (_r, _v, id) => {
      toast.success('Dados do escritório atualizados.', { id });
      qc.invalidateQueries({ queryKey: ['office'] });
      refreshMe();
      editor.commit();
      onClose();
    },
    onError: (e, _v, id) => applyApiErrors(e, setError, toast, id),
  });
  const editor = useEditorGuard({ values: watch(), addr, areas, suspension }, save.isPending);
  const requestClose = () => editor.close(onClose);
  const err = (p: string) => fieldError(formState.errors, p);
  const addrErr = (k: string) => fieldError(formState.errors, `address.${k}`);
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
    <Modal
      open
      onClose={requestClose}
      size="wide"
      title="Editar dados do escritório"
      footer={
        <ModalActions onCancel={requestClose} confirmLabel="Salvar" form={formId} loading={save.isPending} />
      }
    >
      <form id={formId} className="stack-sm" onSubmit={submit}>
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
          <Field label="Telefone" htmlFor="o-phone">
            <Controller
              control={control}
              name="phone"
              render={({ field }) => (
                <MaskedInput id="o-phone" mask="phone" value={field.value ?? ''} onChange={field.onChange} />
              )}
            />
          </Field>
          <Field label="Email" htmlFor="o-email" error={err('email')}>
            <TextInput id="o-email" type="email" {...register('email')} invalid={!!err('email')} />
          </Field>
          <Field label="Site" htmlFor="o-site">
            <TextInput id="o-site" {...register('website')} />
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
        <h3 style={{ margin: 'var(--space-4) 0 0' }}>Endereço</h3>
        <FormRow cols={3}>
          <Field label="CEP" error={addrErr('zipCode')}>
            <MaskedInput
              aria-label="CEP"
              mask="cep"
              value={addr.zipCode}
              onChange={onCep}
              invalid={!!addrErr('zipCode')}
            />
          </Field>
          <Field label="Rua" error={addrErr('street')}>
            <TextInput
              aria-label="Rua"
              value={addr.street}
              onChange={(e) => setAddr({ ...addr, street: e.target.value })}
              invalid={!!addrErr('street')}
            />
          </Field>
          <Field label="Número" error={addrErr('number')}>
            <TextInput
              aria-label="Número"
              value={addr.number}
              onChange={(e) => setAddr({ ...addr, number: e.target.value })}
              invalid={!!addrErr('number')}
            />
          </Field>
          <Field label="Bairro" error={addrErr('district')}>
            <TextInput
              aria-label="Bairro"
              value={addr.district}
              onChange={(e) => setAddr({ ...addr, district: e.target.value })}
              invalid={!!addrErr('district')}
            />
          </Field>
          <Field label="Complemento">
            <TextInput
              aria-label="Complemento"
              value={addr.complement}
              onChange={(e) => setAddr({ ...addr, complement: e.target.value })}
            />
          </Field>
          <Field label="Cidade" error={addrErr('city')}>
            <TextInput
              aria-label="Cidade"
              value={addr.city}
              onChange={(e) => setAddr({ ...addr, city: e.target.value })}
              invalid={!!addrErr('city')}
            />
          </Field>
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
      </form>
    </Modal>
  );
}
