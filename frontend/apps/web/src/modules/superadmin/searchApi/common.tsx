import { useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, Controller, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import {
  Badge,
  Button,
  Checkbox,
  COLUMN_WIDTH,
  Field,
  FileDrop,
  Icon,
  FormRow,
  MaskedInput,
  Select,
  Skeleton,
  Switch,
  TextInput,
  useConfirm,
  useDraftGuard,
  useToast,
  type Column,
} from '@orvya/ui';
import { ExternalLink } from '@orvya/ui/icons';
import { api, errorMessage } from '@/lib/api';
import { applyApiErrors, onInvalid } from '@/lib/forms';
import { dateTime } from '@/lib/format';
import { StaleNotice } from '../components/shared';
import { ErrorCard, useSaPerms, useTestAction } from '../ui';

/** Endereço das telas (Integrações › Consultas judiciais). */
export const BASE = '/superadmin/integrations/courts';
/** Prefixo da API das consultas judiciais (inalterado). */
export const API_BASE = '/superadmin/api-buscas';
export const KEY = ['sa', 'search-api'];
const PERIODS = [
  { value: '24h', label: 'Últimas 24 horas' },
  { value: '7d', label: 'Últimos 7 dias' },
  { value: '30d', label: 'Últimos 30 dias' },
  { value: 'all', label: 'Todo o período' },
] as const;
export type Period = (typeof PERIODS)[number]['value'];
/** Período do endereço; valor desconhecido cai no padrão das telas. */
export const periodOf = (value: string): Period => PERIODS.find((p) => p.value === value)?.value ?? '7d';
type TestResult = {
  ok: boolean;
  message: string;
  steps?: { label: string; ok: boolean; message: string }[];
};
export type Test = { at: string; ok: boolean; message: string } | null;
export type Page<T> = { items: T[]; total: number };
export const when = (value?: string | null) => (value ? dateTime(value) : '—');
export const number = (value: number) => value.toLocaleString('pt-BR');
export const usd = (value: number | null | undefined, digits = 2) =>
  value == null
    ? '—'
    : value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export function useData<T>(
  path: string,
  params: Record<string, string | number> = {},
  enabled = true,
  pollUntil?: (data: T | undefined) => boolean,
) {
  // "Todo o período" soma até 2 anos de consultas: com a aba aberta, só de 5 em 5 minutos.
  const listInterval = params.period === 'all' ? 300_000 : 30_000;
  return useQuery({
    queryKey: [...KEY, path, params],
    queryFn: ({ signal }: { signal: AbortSignal }) => api.get<T>(API_BASE + path, params, { signal }),
    // Acompanhamento de job para no erro (404 de job expirado ou de outro usuário); listas seguem no ciclo delas.
    refetchInterval: (query) =>
      pollUntil
        ? query.state.status !== 'error' && pollUntil(query.state.data)
          ? 3000
          : false
        : listInterval,
    enabled,
  });
}
/** Erro só sem dados: uma releitura que falha avisa e mantém a página, com o que está sendo preenchido. */
export function QueryState({
  query,
  children,
}: {
  query: { data?: unknown; isError: boolean; error: unknown; refetch: () => unknown };
  children: ReactNode;
}) {
  if (query.data === undefined)
    return query.isError ? (
      <ErrorCard error={query.error} onRetry={() => query.refetch()} />
    ) : (
      <Skeleton count={5} />
    );
  return (
    <>
      {query.isError && <StaleNotice what="esta página" onRetry={() => void query.refetch()} />}
      {children}
    </>
  );
}
const LABELS: Record<string, string> = {
  WORKING: 'Funcionando',
  UNSTABLE: 'Instável',
  ERROR: 'Com problema',
  DISABLED: 'Desativado',
  UNVERIFIED: 'Não verificado',
  OFF: 'Desligada',
  PROBLEM: 'Com problema',
  REFUSED: 'Recusada',
  NOT_CONFIGURED: 'Não configurada',
  SOLVED: 'Resolvido',
  FAILED: 'Falhou',
  REJECTED: 'Recusado',
  PENDING: 'Pendente',
  UNKNOWN: 'A conferir',
  SUCCESS: 'Sucesso',
  NOT_FOUND: 'Não encontrado',
  DONE: 'Concluída',
  RUNNING: 'Em execução',
};
const CAPTCHA_KINDS: Record<string, string> = {
  IMAGE: 'Imagem',
  TURNSTILE: 'Cloudflare Turnstile',
  RECAPTCHA_V2: 'reCAPTCHA',
  RECAPTCHA_V3: 'reCAPTCHA v3',
  TENCENT: 'Tencent',
};
export const captchaKind = (value: string) => CAPTCHA_KINDS[value] ?? value;
/** Em execução no azul de informação, como nos demais selos de situação do app (`StatusBadge`). */
const STATUS_TONE: Record<string, 'success' | 'warning' | 'danger' | 'info'> = {
  WORKING: 'success',
  SUCCESS: 'success',
  SOLVED: 'success',
  DONE: 'success',
  RUNNING: 'info',
  UNSTABLE: 'warning',
  PENDING: 'warning',
  NOT_CONFIGURED: 'warning',
  ERROR: 'danger',
  PROBLEM: 'danger',
  FAILED: 'danger',
  REFUSED: 'danger',
  REJECTED: 'danger',
};
export const Status = ({ value }: { value: string }) => (
  <Badge status tone={STATUS_TONE[value] ?? 'neutral'}>
    {LABELS[value] ?? value}
  </Badge>
);
export function PeriodSelect({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <Select
      style={{ width: 'auto' }}
      aria-label="Período"
      value={value}
      onChange={(e) => onChange(e.target.value as Period)}
      options={[...PERIODS]}
    />
  );
}
/** Linha "Último teste" dos cartões de situação: data e mensagem gravadas (vermelho quando falhou). */
export function testRow(value?: Test): [ReactNode, ReactNode] {
  return [
    'Último teste',
    value ? (
      <span className={value.ok ? undefined : 'text-destructive'}>
        {when(value.at)} · {value.message}
      </span>
    ) : (
      'Nunca testado'
    ),
  ];
}

/** Link do portal ou da documentação oficial, no cabeçalho dos cartões de situação (`Card` com `rows`); abre em nova aba. */
export function OfficialLink({ href, label }: { href: string; label: string }) {
  return (
    <Button variant="link" size="sm" asChild>
      <a href={href} target="_blank" rel="noreferrer">
        {label}
        <ExternalLink aria-hidden />
      </a>
    </Button>
  );
}

/** Etapas do teste recém-executado: diagnóstico neutro; o desfecho do teste vem no toast. */
function TestSteps({ steps }: { steps?: TestResult['steps'] }) {
  if (!steps?.length) return null;
  return (
    <ul
      className="m-0 basis-full list-none space-y-0.5 p-0 pt-1 text-sm text-muted-foreground [overflow-wrap:anywhere]"
      aria-label="Etapas do teste"
    >
      {steps.map((s) => (
        <li key={s.label}>
          <Icon name={s.ok ? 'check' : 'times'} size="xs" aria-label={s.ok ? 'Sucesso' : 'Falha'} /> {s.label}
          : {s.message}
        </li>
      ))}
    </ul>
  );
}
export function TestButton({
  path,
  label = 'Testar conexão',
  body = {},
}: {
  path: string;
  label?: string;
  body?: unknown;
}) {
  const qc = useQueryClient();
  const p = useSaPerms();
  const test = useTestAction<TestResult, unknown>(API_BASE + path, {
    outcome: (r) => ({ tone: r.ok ? 'success' : 'error', message: r.message }),
    onDone: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
  return (
    <>
      {p.canWrite && (
        <Button
          variant="outline"
          className="max-w-full max-sm:h-auto max-sm:min-h-(--control-h-md) max-sm:py-2 max-sm:whitespace-normal"
          loading={test.pending}
          onClick={() => test.run(body)}
        >
          {label}
        </Button>
      )}
      <TestSteps steps={test.result?.steps} />
    </>
  );
}
export function RemoveButton({
  path,
  label = 'Remover credenciais',
  note,
}: {
  path: string;
  label?: string;
  /** O que mais sai com as credenciais, dito na confirmação. */
  note?: string;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const p = useSaPerms();
  const m = useMutation({
    mutationFn: () => api.del(API_BASE + path),
    onMutate: () => toast.loading('Removendo credenciais…'),
    onSuccess: (_r, _v, id) => {
      toast.success('Credenciais removidas e integração desativada.', { id });
      qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  return p.canWrite ? (
    <Button
      variant="destructive"
      loading={m.isPending}
      onClick={async () => {
        if (
          await confirm({
            title: label,
            message: `As consultas que dependem destas credenciais ficarão indisponíveis até uma nova configuração.${note ? ` ${note}` : ''}`,
            confirmLabel: 'Remover',
            danger: true,
          })
        )
          m.mutate();
      }}
    >
      {label}
    </Button>
  ) : null;
}
export type FormField = {
  name: string;
  label: string;
  type?: 'percent' | 'number' | 'password' | 'checkbox' | 'select' | 'file' | 'hosts' | 'cpf';
  hint?: string;
  options?: { value: string; label: string }[];
  show?: (values: Record<string, unknown>) => boolean;
  step?: string;
  /** Bloco do formulário (`groups` do `SettingsForm`); sem bloco, o campo fica acima deles. */
  group?: string;
};
/** Bloco do formulário: metade da largura (ao lado de outro) ou a linha toda (`wide`), com os campos em colunas. */
export type FormGroup = {
  id: string;
  title: string;
  description?: ReactNode;
  aside?: ReactNode;
  wide?: boolean;
};
export function SettingsForm({
  schema,
  values,
  fields,
  path,
  saveLabel = 'Salvar configurações',
  groups,
}: {
  schema: z.ZodType;
  values: Record<string, unknown>;
  fields: FormField[];
  path: string;
  saveLabel?: string;
  groups?: FormGroup[];
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const perms = useSaPerms();
  const form = useForm<Record<string, unknown>>({
    defaultValues: values,
    resolver: zodResolver(schema as z.ZodType<Record<string, unknown>, Record<string, unknown>>) as Resolver<
      Record<string, unknown>
    >,
  });
  const current = form.watch();
  const signature = JSON.stringify(values);
  useEffect(() => {
    if (!form.formState.isDirty) form.reset(values);
  }, [signature]);
  const mutation = useMutation({
    mutationFn: (v: Record<string, unknown>) => api.put(API_BASE + path, v),
    onMutate: () => toast.loading('Salvando configurações…'),
    onSuccess: (_r, _v, id) => {
      draft.commit();
      toast.success('Configurações salvas.', { id });
      const next = { ...form.getValues() };
      for (const f of fields) if (f.type === 'password' || f.type === 'file') next[f.name] = '';
      form.reset(next);
      qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e, _v, id) => applyApiErrors(e, form.setError, toast, id),
  });
  const draft = useDraftGuard(form.formState.isDirty, mutation.isPending);
  const visible = fields.filter((f) => !f.show || f.show(current));
  const renderField = (f: FormField) => (
    <Field
      key={f.name}
      // Marcações ocupam a linha toda: não ficam desalinhadas ao lado de um campo com rótulo.
      className={f.type === 'checkbox' ? 'md:col-span-2' : undefined}
      label={f.type === 'checkbox' ? undefined : f.label}
      hint={f.hint}
      error={form.formState.errors[f.name]?.message}
    >
      {f.type === 'checkbox' ? (
        // O Checkbox é um botão do Radix: `register` não recebe a marcação nem mostra o valor gravado.
        <Controller
          control={form.control}
          name={f.name}
          render={({ field }) => (
            <Checkbox
              label={f.label}
              name={field.name}
              ref={field.ref}
              checked={field.value === true}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              onBlur={field.onBlur}
            />
          )}
        />
      ) : f.type === 'select' ? (
        <Select {...form.register(f.name)} options={f.options ?? []} />
      ) : f.type === 'file' ? (
        <CertificateDrop
          value={typeof current[f.name] === 'string' ? (current[f.name] as string) : ''}
          onChange={(base64) => form.setValue(f.name, base64, { shouldDirty: true, shouldValidate: true })}
        />
      ) : f.type === 'hosts' ? (
        <Controller
          name={f.name}
          control={form.control}
          render={({ field }) => (
            <HostsInput values={Array.isArray(field.value) ? field.value : []} onChange={field.onChange} />
          )}
        />
      ) : f.type === 'percent' ? (
        <Controller
          control={form.control}
          name={f.name}
          render={({ field }) => (
            <TextInput
              aria-label={f.label}
              type="number"
              min={0}
              max={100}
              step={1}
              // Guardado como fração: sem arredondar, 0.55 * 100 apareceria como 55.00000000000001.
              value={
                field.value == null || field.value === ''
                  ? ''
                  : String(Math.round(Number(field.value) * 10_000) / 100)
              }
              onChange={(event) =>
                field.onChange(event.target.value === '' ? '' : Number(event.target.value) / 100)
              }
            />
          )}
        />
      ) : f.type === 'cpf' ? (
        <Controller
          control={form.control}
          name={f.name}
          render={({ field }) => (
            <MaskedInput
              aria-label={f.label}
              mask="cpf"
              autoComplete="off"
              value={field.value == null ? '' : String(field.value)}
              onChange={field.onChange}
            />
          )}
        />
      ) : (
        <TextInput
          {...form.register(f.name)}
          type={f.type === 'password' ? 'password' : f.type === 'number' ? 'number' : 'text'}
          step={f.step ?? 'any'}
          autoComplete={f.type === 'password' ? 'new-password' : 'off'}
        />
      )}
    </Field>
  );
  return (
    <form onSubmit={form.handleSubmit((v) => mutation.mutate(v), onInvalid(toast))}>
      <fieldset disabled={!perms.canWrite || mutation.isPending} className="m-0 min-w-0 border-0 p-0">
        {groups ? (
          <div className="flex flex-col gap-4">
            {visible.some((f) => !f.group) && (
              <FormRow cols={2}>{visible.filter((f) => !f.group).map(renderField)}</FormRow>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              {groups.map((g) => (
                <section
                  key={g.id}
                  aria-labelledby={`form-group-${g.id}`}
                  className={`min-w-0 rounded-lg border border-border p-4${g.wide ? ' md:col-span-2' : ''}`}
                >
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 id={`form-group-${g.id}`} className="m-0 text-sm font-semibold">
                        {g.title}
                      </h3>
                      {g.description && (
                        <p className="m-0 mt-1 text-xs text-muted-foreground">{g.description}</p>
                      )}
                    </div>
                    {g.aside}
                  </div>
                  <FormRow cols={g.wide ? 2 : 1}>
                    {visible.filter((f) => f.group === g.id).map(renderField)}
                  </FormRow>
                </section>
              ))}
            </div>
          </div>
        ) : (
          <FormRow cols={2}>{visible.map(renderField)}</FormRow>
        )}
      </fieldset>
      {perms.canWrite && (
        <div className="form-actions">
          {form.formState.isDirty && (
            <Button variant="outline" disabled={mutation.isPending} onClick={() => form.reset(values)}>
              Descartar
            </Button>
          )}
          <Button type="submit" loading={mutation.isPending}>
            {saveLabel}
          </Button>
        </div>
      )}
    </form>
  );
}

/**
 * Certificado das credenciais (.pfx ou .p12, até 1 MB) no `FileDrop` do design system, o mesmo envio de arquivo das demais
 * telas: o formato e o tamanho são conferidos ao escolher ou arrastar, e o arquivo vai ao formulário em base64. Quando o
 * formulário volta a ficar sem arquivo (ex.: depois de salvar), a lista do campo também esvazia.
 */
function CertificateDrop({ value, onChange }: { value: string; onChange: (base64: string) => void }) {
  const toast = useToast();
  const [files, setFiles] = useState<File[]>([]);
  useEffect(() => {
    if (!value) setFiles([]);
  }, [value]);
  return (
    <FileDrop
      files={files}
      multiple={false}
      accept=".pfx,.p12,application/x-pkcs12"
      maxSize={1024 * 1024}
      label="Arraste o certificado aqui ou clique para selecionar"
      buttonLabel="Selecionar certificado"
      onChange={(next) => {
        setFiles(next);
        const file = next[0];
        if (!file) return onChange('');
        const reader = new FileReader();
        reader.onload = () => onChange(String(reader.result).split(',')[1] ?? '');
        reader.onerror = () => toast.error('Não foi possível ler o certificado.');
        reader.readAsDataURL(file);
      }}
    />
  );
}

const hostsOf = (text: string) =>
  text
    .split(',')
    .map((host) => host.trim())
    .filter(Boolean);

/** A lista vai ao formulário a cada tecla (o Enter salva sem sair do campo); o texto fica como foi digitado. */
function HostsInput({ values, onChange }: { values: string[]; onChange: (values: string[]) => void }) {
  const list = values.join(', ');
  const [text, setText] = useState(list);
  useEffect(() => setText((typed) => (hostsOf(typed).join(', ') === list ? typed : list)), [list]);
  return (
    <TextInput
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        onChange(hostsOf(event.target.value));
      }}
    />
  );
}

/** Teste de um tribunal na linha da lista: o desfecho vem no toast (as etapas ficam na página do tribunal). */
function CourtTestButton({ slug, acronym }: { slug: string; acronym: string }) {
  const qc = useQueryClient();
  const test = useTestAction<TestResult, unknown>(`${API_BASE}/courts/${slug}/test`, {
    loading: `Testando o ${acronym}…`,
    outcome: (r) => ({ tone: r.ok ? 'success' : 'error', message: `${acronym}: ${r.message}` }),
    onDone: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
  return (
    <Button variant="outline" size="sm" loading={test.pending} onClick={() => test.run({})}>
      Testar
    </Button>
  );
}

/** Interruptor de um campo da configuração do tribunal, gravado na hora. */
function CourtToggle({
  slug,
  field,
  value,
  disabled = false,
  saved,
  label,
}: {
  slug: string;
  field: 'enabled' | 'jusbrOnly';
  value: boolean;
  disabled?: boolean;
  /** Aviso depois de gravar. */
  saved: (value: boolean) => string;
  label: string;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const m = useMutation({
    mutationFn: (next: boolean) => api.put(`${API_BASE}/courts/${slug}`, { [field]: next }),
    onSuccess: (_r, next) => {
      toast.success(saved(next));
      qc.invalidateQueries({ queryKey: KEY });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Switch
      checked={m.isPending ? !!m.variables : value}
      disabled={disabled || m.isPending}
      onChange={(next) => m.mutate(next)}
      label={<span className="sr-only">{label}</span>}
    />
  );
}

/** Interruptor de um tribunal na linha da lista (só o dele; o resto da configuração fica na página do tribunal). */
export function CourtSwitch({
  slug,
  acronym,
  enabled,
  disabled,
}: {
  slug: string;
  acronym: string;
  enabled: boolean;
  disabled?: boolean;
}) {
  return (
    <CourtToggle
      slug={slug}
      field="enabled"
      value={enabled}
      disabled={disabled}
      saved={(on) => `${acronym} ${on ? 'ligado' : 'desligado'}.`}
      label={`Consultar o ${acronym}`}
    />
  );
}

/** "Só JUS.BR" de um tribunal: sem consulta ao sistema dele (sem login e sem CAPTCHA), direto ao JUS.BR/DJEN. */
export function JusbrOnlySwitch({
  slug,
  acronym,
  jusbrOnly,
  source = 'sistema do tribunal',
}: {
  slug: string;
  acronym: string;
  jusbrOnly: boolean;
  /** Fonte consultada com o interruptor desligado, no aviso. */
  source?: string;
}) {
  return (
    <CourtToggle
      slug={slug}
      field="jusbrOnly"
      value={jusbrOnly}
      saved={(on) => `${acronym}: ${on ? 'só pelo JUS.BR' : `pelo ${source}`}.`}
      label={`Consultar o ${acronym} só pelo JUS.BR`}
    />
  );
}

/** Estado em três cores (quadro de situação e página pública): verde, amarelo, vermelho; cinza para desligado ou sem dados. */
export type BoardState = 'OPERATIONAL' | 'SLOW' | 'DOWN' | 'OFF' | 'UNKNOWN';
export const BOARD_LABELS: Record<BoardState, string> = {
  OPERATIONAL: 'Funcionando',
  SLOW: 'Lentidão',
  DOWN: 'Fora do ar',
  OFF: 'Desligado',
  UNKNOWN: 'Sem verificação',
};
export const BOARD_STATES = Object.keys(BOARD_LABELS) as BoardState[];
const DOT: Record<BoardState, string> = {
  OPERATIONAL: 'bg-success',
  SLOW: 'bg-warning',
  DOWN: 'bg-destructive',
  OFF: 'bg-muted-foreground/40',
  UNKNOWN: 'bg-muted-foreground/40',
};
export function StateDot({ state, title }: { state: BoardState; title?: string }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap" title={title}>
      <span aria-hidden className={`inline-block size-2.5 shrink-0 rounded-full ${DOT[state]}`} />
      {BOARD_LABELS[state]}
    </span>
  );
}

/** Situação dos conectores (WORKING…) no mesmo ponto colorido do quadro. */
export const courtState = (status: string): BoardState =>
  status === 'WORKING'
    ? 'OPERATIONAL'
    : status === 'UNSTABLE'
      ? 'SLOW'
      : status === 'ERROR'
        ? 'DOWN'
        : status === 'DISABLED'
          ? 'OFF'
          : 'UNKNOWN';

/** Colunas iguais nas listas de tribunais (visão geral, segmentos e TRTs). */
export const totalColumn: Column<{ total: number }> = {
  key: 'total',
  header: 'Consultas',
  width: COLUMN_WIDTH.number,
  align: 'right',
  render: (r) => number(r.total),
};
export const errorsColumn: Column<{ errors: number }> = {
  key: 'errors',
  header: 'Erros',
  width: COLUMN_WIDTH.number,
  align: 'right',
  render: (r) => <span className={r.errors ? 'text-destructive' : undefined}>{number(r.errors)}</span>,
};
export const courtStatusColumn: Column<{ status: string; message: string }> = {
  key: 'status',
  header: 'Situação',
  width: COLUMN_WIDTH.status,
  render: (r) => <StateDot state={courtState(r.status)} title={r.message} />,
};
export const lastQueryColumn: Column<{ lastQueryAt: string | null }> = {
  key: 'last',
  header: 'Última consulta',
  width: COLUMN_WIDTH.dateTime,
  hideBelow: 'xl',
  render: (r) => <span className="whitespace-nowrap">{when(r.lastQueryAt)}</span>,
};
export const courtTestColumn: Column<{ slug: string; acronym: string }> = {
  key: 'run',
  header: <span className="sr-only">Testar</span>,
  label: 'Testar',
  width: 96,
  render: (r) => <CourtTestButton slug={r.slug} acronym={r.acronym} />,
};
