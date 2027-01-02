import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  COLUMN_WIDTH,
  CopyButton,
  EmptyState,
  Field,
  FilterButton,
  MaskedInput,
  PasswordInput,
  Segmented,
  StatusDot,
  Table,
  Textarea,
  TextInput,
  Toolbar,
  type Column,
} from '@orvya/ui';
import { dateTime, relative } from '@/lib/format';
import { ODS_KEY, useOds, useOdsAction, type OdsMethod, type OdsPage } from '../client';
import { odsPath } from '../paths';
import { OdsPagination } from '../ui';
import { tag } from './text';
import type { Credentials, FailedSend, FailureFilters } from './types';

// Peças comuns das páginas WhatsApp e SMS do ODSign.

/**
 * `useOdsAction` que relê as telas em toda recusa, mesmo a que aponta um campo: várias ações destes canais fazem parte do
 * pedido e respondem com o que faltou (criar os modelos recomendados, atualizar o saldo, testar a conexão).
 */
export function useMessageAction() {
  const { run: send, ...rest } = useOdsAction();
  const client = useQueryClient();
  const run = useCallback<typeof send>(
    async (...args) => {
      const result = await send(...args);
      if (!result) void client.invalidateQueries({ queryKey: [...ODS_KEY, 'page'] });
      return result;
    },
    [send, client],
  );
  return { ...rest, run };
}

/** Botão de uma ação sem formulário, com o próprio andamento; some para quem só consulta. */
export function RunButton({
  path,
  body,
  method = 'POST',
  children,
  disabled,
  reason,
  variant = 'outline',
  size = 'sm',
}: {
  path: string;
  body?: Record<string, unknown>;
  method?: OdsMethod;
  children: ReactNode;
  disabled?: boolean;
  /** Por que está desabilitado. */
  reason?: string | null;
  variant?: 'default' | 'outline' | 'ghost';
  size?: 'sm' | 'lg';
}) {
  const { canWrite } = useOds();
  const { run, pending } = useMessageAction();
  if (!canWrite) return null;
  return (
    <Button
      variant={variant}
      size={size}
      loading={pending}
      disabled={disabled || !!reason}
      title={reason ?? undefined}
      onClick={() => void run(method, path, body)}
    >
      {children}
    </Button>
  );
}

/** Campos de um cartão: para quem só consulta, todos desabilitados. */
export const Fields = ({ children }: { children: ReactNode }) => (
  <fieldset disabled={!useOds().canWrite} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
    {children}
  </fieldset>
);

export const Note = ({ children, tone }: { children: ReactNode; tone?: 'warning' | 'danger' }) => (
  <p
    className={`m-0 text-xs [overflow-wrap:anywhere] ${tone === 'danger' ? 'text-destructive' : tone === 'warning' ? 'text-warning-soft-foreground' : 'text-muted-foreground'}`}
  >
    {children}
  </p>
);

/** Valor para copiar e colar em outro sistema. `shown`: o que aparece na tela quando o valor traz um segredo. */
export function CopyField({
  label,
  value,
  shown,
  hint,
}: {
  label: string;
  value: string | null;
  shown?: string;
  hint?: ReactNode;
}) {
  return (
    <div data-fields="stacked">
      <Field label={label} hint={hint}>
        <div className="flex items-center gap-2">
          <TextInput readOnly value={value ? (shown ?? value) : ''} placeholder="Ainda não gerado" />
          <CopyButton iconOnly text={value} disabled={!value} label={`Copiar ${label.toLowerCase()}`} />
        </div>
      </Field>
    </div>
  );
}

export interface SetupStep {
  title: string;
  text: string;
  done: boolean;
  action?: ReactNode;
}
/** Primeiros passos de um canal, com a ação do que falta; some quando está tudo feito. */
export function SetupSteps({ steps }: { steps: SetupStep[] }) {
  if (steps.every((s) => s.done)) return null;
  return (
    <Card title="Primeiros passos" flush>
      <ol className="m-0 list-none divide-y divide-border p-0">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <StatusDot tone={s.done ? 'success' : 'off'} label={s.done ? 'Feito' : 'Pendente'} />
            <div className="min-w-48 flex-1">
              <p className="m-0 text-sm font-medium">
                {i + 1}. {s.title}
              </p>
              <p className="m-0 text-xs text-muted-foreground">{s.text}</p>
            </div>
            {!s.done && s.action}
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** Topo do canal ainda sem conexão: o que ele faz, o passo a passo e a ação que leva à aba Conexão. */
export const ChannelSetup = ({
  title,
  children,
  steps,
  actions,
}: {
  title: string;
  children: ReactNode;
  steps: string[];
  actions: ReactNode;
}) => (
  <Card title={title} wrapperClassName="mb-5" footer={actions}>
    <p className="m-0 max-w-3xl text-sm text-muted-foreground">{children}</p>
    <ol className="m-0 mt-3 max-w-3xl list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
      {steps.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ol>
  </Card>
);

/** Situação de uma conexão: a bolinha no tom, o nome, o detalhe e o último teste. */
export const HealthLine = ({
  tone,
  label,
  detail,
  testedAt,
}: {
  tone: 'success' | 'warning' | 'danger' | 'neutral';
  label: string;
  detail?: ReactNode;
  /** Undefined: sem a linha do teste. */
  testedAt?: string | null;
}) => (
  <div className="flex items-start gap-3">
    <span className="mt-1.5 flex">
      <StatusDot tone={tone} />
    </span>
    <div className="min-w-0 text-sm">
      <p className="m-0 font-medium">{label}</p>
      {detail && <p className="m-0 text-muted-foreground [overflow-wrap:anywhere]">{detail}</p>}
      {testedAt !== undefined && (
        <p className="m-0 mt-1 text-xs text-muted-foreground">
          Último teste: {testedAt ? `${relative(testedAt)} (${dateTime(testedAt)})` : 'nunca testada'}
        </p>
      )}
    </div>
  </div>
);

/** Texto com variáveis: o clique em uma delas a põe onde está o cursor. */
export function VariableField({
  label,
  value,
  onChange,
  variables,
  byName,
  used = [],
  max,
  rows = 6,
  error,
  hint,
  required,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  variables: { key: string; label: string; example?: string }[];
  /** Mostra o nome da informação no botão, não a variável. */
  byName?: boolean;
  used?: string[];
  max: number;
  rows?: number;
  error?: string | null;
  hint?: ReactNode;
  required?: boolean;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const touched = useRef(false);
  const insert = (key: string) => {
    const el = field.current;
    if (!el) return;
    const [start, end] = touched.current
      ? [el.selectionStart, el.selectionEnd]
      : [el.value.length, el.value.length];
    el.focus();
    el.setRangeText(tag(key), start, end, 'end');
    // Como se fosse digitado: a gaveta também percebe a alteração antes de descartar.
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  return (
    <div className="flex flex-col gap-2">
      <Field
        label={label}
        required={required}
        error={error}
        hint={hint}
        counter={{ value: value.length, max }}
      >
        <Textarea
          ref={field}
          rows={rows}
          maxLength={max}
          value={value}
          onFocus={() => (touched.current = true)}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
      {variables.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Inserir no texto">
          {variables.map((v) => (
            <Button
              key={v.key}
              size="sm"
              variant={used.includes(v.key) ? 'secondary' : 'outline'}
              title={v.example ? `Exemplo: ${v.example}` : v.label}
              onClick={() => insert(v.key)}
            >
              {byName ? v.label : tag(v.key)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Enviar um teste para um celular, dentro da gaveta de uma ação. `blocked`: por que não dá para testar agora. */
export function TestSend({
  path,
  description,
  blocked,
}: {
  path: string;
  description: string;
  blocked?: string | null;
}) {
  const { run, pending, errors } = useMessageAction();
  const [phone, setPhone] = useState('');
  const reason = blocked || (phone.trim() ? null : 'Digite o celular que vai receber o teste.');
  const send = () => {
    if (!reason && !pending) void run('POST', path, { phone });
  };
  return (
    <section className="flex flex-col gap-3 border-0 border-t border-solid border-border pt-5">
      <div>
        <h3 className="m-0 text-sm font-semibold">Enviar teste</h3>
        <p className="m-0 mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      <Field label="Celular" error={errors.phone} hint={blocked}>
        <div className="flex flex-wrap gap-2">
          <div className="min-w-48 flex-1">
            <MaskedInput
              mask="phoneWithDdi"
              aria-label="Celular para o teste"
              value={phone}
              onChange={setPhone}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                e.preventDefault();
                send();
              }}
            />
          </div>
          <Button
            variant="outline"
            loading={pending}
            disabled={!!reason}
            title={reason ?? undefined}
            onClick={send}
          >
            Enviar teste
          </Button>
        </div>
      </Field>
    </section>
  );
}

const PERIODS = [
  { value: 'today', label: 'Hoje' },
  { value: '7d', label: 'Últimos 7 dias' },
  { value: 'month', label: 'Este mês' },
  { value: 'all', label: 'Todo o período' },
];
const WHEN: Record<string, string> = {
  today: 'hoje',
  '7d': 'nos últimos 7 dias',
  '30d': 'nos últimos 30 dias',
  month: 'neste mês',
  all: 'até agora',
};

/** Envios com falha de um canal: o que o provedor recusou, com o motivo, e o que nem chegou a sair. */
export function Failures({
  rows,
  filters,
  provider,
  refreshing,
  onChange,
}: {
  rows: OdsPage<FailedSend>;
  filters: FailureFilters;
  provider: 'Meta' | 'provedor';
  refreshing?: boolean;
  onChange: (patch: { failure?: string | null; period?: string | null; page?: number }) => void;
}) {
  const { has } = useOds();
  const skipped = filters.failure === 'skipped';
  const columns: Column<FailedSend>[] = [
    { key: 'at', header: 'Data', width: COLUMN_WIDTH.dateTime, render: (r) => dateTime(r.at) },
    {
      key: 'message',
      header: 'Mensagem',
      render: (r) => (
        <div>
          <span className="font-medium">{r.action_label}</span>
          {(r.template || r.provider) && (
            <Note>{r.template ? `Modelo ${r.template}` : `via ${r.provider}`}</Note>
          )}
        </div>
      ),
    },
    { key: 'to', header: 'Destino', hideBelow: 'lg', render: (r) => r.to || '—' },
    {
      key: 'account',
      header: 'Conta',
      hideBelow: 'lg',
      render: (r) => <AccountName account={r.account} linked={has('accounts')} />,
    },
    {
      key: 'error',
      header: skipped ? 'Motivo' : `Erro ${provider === 'Meta' ? 'da Meta' : 'do provedor'}`,
      width: '34%',
      render: (r) => (
        <div className="[overflow-wrap:anywhere]">
          {r.code && (
            <Note tone="danger">
              {provider === 'Meta' ? 'Erro' : 'Situação'} {r.code}
            </Note>
          )}
          {r.error || '—'}
        </div>
      ),
    },
  ];
  return (
    <>
      <Toolbar>
        <Segmented
          ariaLabel="Tipo de falha"
          value={filters.failure}
          onChange={(v) => onChange({ failure: v === 'failed' ? null : v })}
          options={[
            { value: 'failed', label: `Recusadas ${provider === 'Meta' ? 'pela Meta' : 'pelo provedor'}` },
            { value: 'skipped', label: 'Não enviadas' },
          ]}
        />
        <FilterButton
          title="Filtros dos envios com falha"
          value={{ period: filters.period === '30d' ? '' : filters.period }}
          onApply={(v) => onChange({ period: v.period || null })}
          onClear={() => onChange({ period: null })}
          groups={[{ key: 'period', title: 'Período', allLabel: 'Últimos 30 dias', options: PERIODS }]}
        />
      </Toolbar>
      <Table
        caption="Envios com falha"
        columns={columns}
        rows={rows.data}
        rowKey={(r) => String(r.id)}
        refreshing={refreshing}
        empty={
          <EmptyState
            compact
            title={skipped ? 'Nenhum envio deixou de sair' : 'Nenhum envio com falha'}
            description={`${skipped ? 'Nenhuma mensagem deixou de sair' : 'Nenhuma mensagem foi recusada'} ${WHEN[filters.period] ?? ''}.`}
          />
        }
      />
      <OdsPagination meta={rows.meta} onPage={(page) => onChange({ page })} />
    </>
  );
}

export const AccountName = ({
  account,
  linked,
}: {
  account: { id: number; name: string } | null;
  linked: boolean;
}) =>
  !account ? (
    <span className="text-muted-foreground">Plataforma</span>
  ) : linked ? (
    <Link to={odsPath.account(account.id)}>{account.name}</Link>
  ) : (
    <>{account.name}</>
  );

/** Segredos das integrações destes canais: em branco mantém o guardado, e o guardado não aparece. */
const SECRETS = ['token', 'app_secret', 'verify_token', 'webhook_token'];

/**
 * Credenciais de uma integração. O rascunho guarda só o que foi mexido, e só isso vai no pedido: o que não foi enviado
 * fica como está no ODSign. `null` no rascunho apaga o valor.
 */
export function useCredentials(saved: Credentials, active: boolean, integration: string) {
  const { run, pending, errors } = useMessageAction();
  const [draft, setDraft] = useState<Record<string, string | boolean | null>>({});
  const [on, setOn] = useState<boolean | null>(null);
  const changed = Object.entries(draft).filter(([k, v]) => {
    if (SECRETS.includes(k)) return v === null ? !!saved[k] : v !== '';
    if (typeof v === 'boolean') return v !== isOn(saved[k]);
    return (v ?? '') !== String(saved[k] ?? '');
  });
  const isActive = on ?? active;
  return {
    pending,
    errors,
    active: isActive,
    setActive: setOn,
    dirty: isActive !== active || changed.length > 0,
    /** Segredos em uso que serão apagados (os que o ODSign gera de novo sozinho não contam). */
    removing: changed.some(([k, v]) => v === null && ['token', 'app_secret'].includes(k)),
    set: (key: string, value: string | boolean | null) => setDraft((d) => ({ ...d, [key]: value })),
    text: (key: string) => String(draft[key] ?? (key in draft ? '' : (saved[key] ?? ''))),
    flag: (key: string) => (typeof draft[key] === 'boolean' ? draft[key] : isOn(saved[key])),
    secret: (key: string) => ({
      stored: !!saved[key],
      draft: key in draft ? (draft[key] as string | null) : '',
      onChange: (value: string | null) => setDraft((d) => ({ ...d, [key]: value })),
      error: errors[`credentials.${key}`],
    }),
    reset: () => {
      setDraft({});
      setOn(null);
    },
    save: async () => {
      const ok = !!(await run('PUT', `/integracoes/${integration}`, {
        active: isActive,
        credentials: Object.fromEntries(changed.map(([k, v]) => [k, v === '' ? null : v])),
      }));
      if (ok) {
        setDraft({});
        setOn(null);
      }
      return ok;
    },
  };
}
const isOn = (v: unknown) => v === true || v === 1 || v === '1' || v === 'true';

/** Campo de um segredo guardado no ODSign: o valor não aparece; dá para trocar ou apagar. */
export function SecretField({
  label,
  stored,
  draft,
  onChange,
  error,
  hint,
  regenerates,
}: {
  label: string;
  stored: boolean;
  /** Vazio mantém o guardado; `null` apaga. */
  draft: string | null;
  onChange: (value: string | null) => void;
  error?: string;
  hint?: ReactNode;
  /** Apagado, o ODSign gera outro ao salvar. */
  regenerates?: boolean;
}) {
  const { canWrite } = useOds();
  const erased = draft === null;
  return (
    <Field
      label={label}
      error={error}
      hint={hint}
      labelExtra={
        stored && canWrite ? (
          <Button variant="link" size="inline" onClick={() => onChange(erased ? '' : null)}>
            {erased ? 'Desfazer' : regenerates ? 'Gerar outro' : 'Remover'}
          </Button>
        ) : undefined
      }
    >
      <PasswordInput
        autoComplete="off"
        disabled={erased}
        value={draft ?? ''}
        placeholder={
          erased
            ? regenerates
              ? 'Outro será gerado ao salvar'
              : 'Será removido ao salvar'
            : stored
              ? 'Guardado. Digite só para trocar'
              : regenerates
                ? 'Em branco, é gerado ao salvar'
                : 'Não informado'
        }
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}
