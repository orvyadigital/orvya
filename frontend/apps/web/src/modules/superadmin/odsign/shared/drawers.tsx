import { useMemo, useState } from 'react';
import {
  Autocomplete,
  Badge,
  Banner,
  Button,
  CalendarInput,
  Field,
  FormModal,
  MoneyInput,
  PasswordInput,
  Select,
  Switch,
  TextInput,
  Textarea,
  type AcOption,
} from '@orvya/ui';
import { masks } from '@orvya/ui';
import { date, money, todayIso } from '@/lib/format';
import { useOdsAction, useOdsImpersonate } from '../client';
import { loadOdsAccounts } from '../ui';
import { MOVE_EFFECT, ODS_BILLING_TYPES } from './actions';
import type { OdsImpersonateTarget, OdsOption, OdsPlanOption, OdsUserRow } from './types';

// Gavetas e janelas de conta, usuário e assinatura do ODSign. Monte com `key` (ou só quando aberta): o formulário parte
// sempre do registro recebido.

const PASSWORD_MIN = 6;
/**
 * Celular guardado (dígitos com o código do país) como a pessoa o digita: o brasileiro sem o 55; o de outro país com o
 * "+", sem o qual o ODSign o leria como brasileiro ao salvar.
 */
export const odsPhoneField = (phone?: string | null) => {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.startsWith('55') && digits.length > 11 ? masks.phone(digits.slice(2)) : `+${digits}`;
};
const taxId = (v: string) => masks.cpfCnpj(v);

const LIMITS = [
  { key: 'max_users', label: 'Usuários' },
  { key: 'max_envelopes_month', label: 'Envelopes por mês' },
  { key: 'max_whatsapp_month', label: 'WhatsApp por mês' },
  { key: 'max_sms_month', label: 'SMS por mês' },
  { key: 'max_short_links_month', label: 'Links curtos por mês' },
  { key: 'max_custom_links', label: 'Finais personalizados' },
] as const;

interface EditableAccount {
  id: number;
  name: string;
  document: string | null;
  email: string | null;
  plan_id: number | null;
  custom_limits: Record<string, number | null>;
}

/** Cadastro da conta: dados, plano (só na nova), limites próprios e, na nova, o administrador (opcional). */
export function AccountDrawer({
  account,
  plans,
  onClose,
}: {
  account: EditableAccount | null;
  plans: OdsOption[];
  onClose: () => void;
}) {
  const { run, pending, errors } = useOdsAction();
  const [form, setForm] = useState({
    name: account?.name ?? '',
    document: account?.document ? taxId(account.document) : '',
    email: account?.email ?? '',
    plan_id: account?.plan_id ? String(account.plan_id) : '',
    admin_name: '',
    admin_email: '',
    admin_phone: '',
    admin_password: '',
  });
  const [limits, setLimits] = useState<Record<string, string>>(() =>
    Object.fromEntries(LIMITS.map((l) => [l.key, String(account?.custom_limits?.[l.key] ?? '')])),
  );
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const submit = async () => {
    const custom_limits = Object.fromEntries(
      LIMITS.map((l) => [l.key, limits[l.key] === '' ? null : Number(limits[l.key])]),
    );
    const { name, document, email, plan_id, ...admin } = form;
    const result = account
      ? await run('PUT', `/contas/${account.id}`, { name, document, email, custom_limits })
      : await run('POST', '/contas', {
          name,
          document,
          email,
          plan_id: plan_id ? Number(plan_id) : null,
          custom_limits,
          ...admin,
        });
    if (result) onClose();
  };
  return (
    <FormModal
      open
      placement="drawer"
      onClose={onClose}
      title={account ? 'Editar conta' : 'Nova conta'}
      confirmLabel={account ? 'Salvar' : 'Criar conta'}
      onConfirm={() => void submit()}
      loading={pending}
    >
      <Field label="Nome" required error={errors.name}>
        <TextInput value={form.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="CPF ou CNPJ" error={errors.document}>
          <TextInput value={form.document} onChange={(e) => set({ document: taxId(e.target.value) })} />
        </Field>
        <Field label="E-mail de cobrança" error={errors.email}>
          <TextInput type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} />
        </Field>
      </div>
      {account ? (
        <p className="m-0 text-sm text-muted-foreground">
          Plano: {plans.find((p) => p.id === account.plan_id)?.name ?? 'sem plano'}. Para trocar, use Ações ›
          Trocar plano na página da conta, que cria a assinatura e a cobrança.
        </p>
      ) : (
        <Field label="Plano" error={errors.plan_id} hint="Define os limites e as funções da conta.">
          <Select
            value={form.plan_id}
            onChange={(e) => set({ plan_id: e.target.value })}
            placeholder="Sem plano"
            options={plans.filter((p) => !p.usage_based).map((p) => ({ value: String(p.id), label: p.name }))}
          />
        </Field>
      )}
      <fieldset className="m-0 flex flex-col gap-4 border-0 p-0">
        <legend className="mb-1 p-0 text-sm font-medium">Limites próprios</legend>
        <p className="m-0 text-sm text-muted-foreground">Em branco, vale o limite do plano.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          {LIMITS.map((l) => (
            <Field key={l.key} label={l.label} error={errors[`custom_limits.${l.key}`]}>
              <TextInput
                type="number"
                min={0}
                placeholder="Do plano"
                value={limits[l.key]}
                onChange={(e) => setLimits((v) => ({ ...v, [l.key]: e.target.value }))}
              />
            </Field>
          ))}
        </div>
      </fieldset>
      {!account && (
        <fieldset className="m-0 flex flex-col gap-4 border-0 p-0">
          <legend className="mb-1 p-0 text-sm font-medium">Administrador da conta (opcional)</legend>
          <Field label="Nome" error={errors.admin_name}>
            <TextInput value={form.admin_name} onChange={(e) => set({ admin_name: e.target.value })} />
          </Field>
          <Field label="E-mail" required={!!form.admin_name} error={errors.admin_email}>
            <TextInput
              type="email"
              value={form.admin_email}
              onChange={(e) => set({ admin_email: e.target.value })}
            />
          </Field>
          <Field
            label="Celular (WhatsApp)"
            error={errors.admin_phone}
            hint="Confirmado pela própria pessoa no primeiro acesso."
          >
            <TextInput
              type="tel"
              value={form.admin_phone}
              onChange={(e) => set({ admin_phone: masks.phoneWithDdi(e.target.value) })}
            />
          </Field>
          <Field
            label="Senha"
            required={!!form.admin_email}
            error={errors.admin_password}
            hint={`Mínimo de ${PASSWORD_MIN} caracteres.`}
          >
            <PasswordInput
              autoComplete="new-password"
              value={form.admin_password}
              onChange={(e) => set({ admin_password: e.target.value })}
            />
          </Field>
        </fieldset>
      )}
    </FormModal>
  );
}

/** Criar ou editar um usuário de cliente. `account`: a conta fixa (na página dela) ou a do filtro da lista. */
export function UserDrawer({
  user,
  roles,
  account,
  fixed,
  onClose,
}: {
  user: OdsUserRow | null;
  roles: Record<string, string>;
  account?: { id: number; name: string } | null;
  fixed?: boolean;
  onClose: () => void;
}) {
  const { run, pending, errors } = useOdsAction();
  const start = user?.account_id
    ? { id: user.account_id, name: user.account ?? account?.name ?? '' }
    : account;
  const [picked, setPicked] = useState<AcOption | null>(
    start ? { id: String(start.id), label: start.name } : null,
  );
  const [form, setForm] = useState({
    name: user?.name ?? '',
    email: user?.email ?? '',
    phone: odsPhoneField(user?.phone),
    role: user?.role ?? 'sender',
    status: user?.status ?? 'active',
    password: '',
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const moving = !!user?.account_id && !!picked && Number(picked.id) !== user.account_id;
  const submit = async () => {
    const body = { ...form, account_id: picked ? Number(picked.id) : null };
    if (await (user ? run('PUT', `/usuarios/${user.id}`, body) : run('POST', '/usuarios', body))) onClose();
  };
  return (
    <FormModal
      open
      placement="drawer"
      onClose={onClose}
      title={user ? 'Editar usuário' : 'Novo usuário'}
      confirmLabel={user ? 'Salvar' : 'Criar usuário'}
      onConfirm={() => void submit()}
      loading={pending}
    >
      <Field label="Nome" required error={errors.name}>
        <TextInput value={form.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <Field label="E-mail" required error={errors.email}>
        <TextInput type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} />
      </Field>
      <Field
        label="Celular (WhatsApp)"
        error={errors.phone}
        hint={
          user?.phone
            ? 'Trocar o número pede uma nova confirmação pelo WhatsApp.'
            : 'A pessoa confirma o número com um código no primeiro acesso.'
        }
      >
        <TextInput
          type="tel"
          value={form.phone}
          onChange={(e) => set({ phone: masks.phoneWithDdi(e.target.value) })}
        />
      </Field>
      {user?.phone && (
        <div>
          <Badge status tone={user.phone_verified ? 'success' : 'warning'}>
            {user.phone_verified ? 'Celular confirmado' : 'Celular não confirmado'}
          </Badge>
        </div>
      )}
      <Field label="Conta" required error={errors.account_id}>
        <Autocomplete
          value={picked}
          onChange={setPicked}
          load={loadOdsAccounts}
          disabled={fixed && !user}
          placeholder="Nome, e-mail ou CNPJ da conta"
        />
      </Field>
      {moving && <Banner tone="info">{MOVE_EFFECT.join(' ')}</Banner>}
      <Field label="Papel na conta" error={errors.role}>
        <Select
          value={form.role}
          onChange={(e) => set({ role: e.target.value })}
          options={Object.entries(roles).map(([value, label]) => ({ value, label }))}
        />
      </Field>
      {user && (
        <Field label="Situação" error={errors.status}>
          <Select
            value={form.status}
            onChange={(e) => set({ status: e.target.value })}
            options={[
              { value: 'active', label: 'Ativo' },
              { value: 'blocked', label: 'Bloqueado' },
            ]}
          />
        </Field>
      )}
      <Field
        label={user ? 'Nova senha (opcional)' : 'Senha'}
        required={!user}
        error={errors.password}
        hint={
          user
            ? `Em branco, a senha atual continua. Mínimo de ${PASSWORD_MIN} caracteres.`
            : `Mínimo de ${PASSWORD_MIN} caracteres. A pessoa já pode entrar com ela, sem convite.`
        }
      >
        <PasswordInput
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => set({ password: e.target.value })}
        />
      </Field>
    </FormModal>
  );
}

/** Acesso de atendimento: quem, o que fica registrado e o tempo, com o motivo opcional. Abre em outra aba. */
export function ImpersonateModal({ target, onClose }: { target: OdsImpersonateTarget; onClose: () => void }) {
  const impersonate = useOdsImpersonate();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <FormModal
      open
      onClose={onClose}
      title={`Entrar como "${target.name}"?`}
      confirmLabel="Acessar para atendimento"
      loading={busy}
      onConfirm={() => {
        setBusy(true);
        void impersonate(target.id, reason.trim() || null).then((ok) => {
          setBusy(false);
          if (ok) onClose();
        });
      }}
    >
      <p className="m-0 text-sm">
        O ODSign abre em outra aba como {target.name}
        {target.email ? ` (${target.email})` : ''}, e você vê o que essa pessoa vê.
      </p>
      <p className="m-0 text-sm text-muted-foreground">
        É só para consulta: nada pode ser enviado, assinado, mudado ou excluído no lugar do cliente. O acesso
        fica em Atividades, em seu nome, e termina sozinho em 60 minutos.
      </p>
      <Field label="Motivo (opcional)" hint="Fica em Atividades, junto com o acesso.">
        <Textarea
          rows={2}
          maxLength={300}
          value={reason}
          placeholder="Ex.: chamado de suporte, conferir um envio"
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
    </FormModal>
  );
}

export interface ExtendTarget {
  type: 'trial' | 'free';
  accountId: number;
  /** Último dia atual (aaaa-mm-dd). */
  until: string | null;
  /** Envios parados no fim dos dias grátis: estender solta. */
  reactivates?: boolean;
}
/** O novo último dia: os dias somados ao último dia atual (ou a hoje, se ele já passou). */
export function extendedUntil(until: string | null, days: number, today: string): string | null {
  if (!Number.isInteger(days) || days < 1) return null;
  const base = until && until >= today ? until : null;
  const d = new Date(`${base ?? today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + (base ? days : days - 1));
  return d.toISOString().slice(0, 10);
}
export function ExtendModal({ target, onClose }: { target: ExtendTarget; onClose: () => void }) {
  const { run, pending, errors } = useOdsAction();
  const [days, setDays] = useState('7');
  const [reason, setReason] = useState('');
  const preview = extendedUntil(target.until, Number(days), todayIso());
  return (
    <FormModal
      open
      onClose={onClose}
      title={target.type === 'free' ? 'Estender os dias grátis' : 'Estender o teste grátis'}
      confirmLabel="Estender"
      loading={pending}
      onConfirm={() =>
        void run('POST', `/contas/${target.accountId}/estender`, {
          type: target.type,
          days: Number(days),
          reason,
        }).then((ok) => ok && onClose())
      }
    >
      <p className="m-0 text-sm">
        Hoje vale até {date(target.until)}. Os dias somam a partir dele (ou de hoje, se já passou).
        {target.reactivates && ' Os envios da conta estão parados: estender os solta na hora.'}
      </p>
      <Field
        label="Dias a mais"
        required
        error={errors.days}
        hint={preview ? `Novo último dia: ${date(preview)}` : 'De 1 a 90 dias.'}
      >
        <TextInput type="number" min={1} max={90} value={days} onChange={(e) => setDays(e.target.value)} />
      </Field>
      <Field label="Motivo" required error={errors.reason} hint="Fica na aba Atividade da conta.">
        <TextInput
          maxLength={200}
          value={reason}
          placeholder="Ex.: negociação em andamento"
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
    </FormModal>
  );
}

export interface SubscriptionDraft {
  plan_id: number | null;
  /** null: nenhum combinado ainda, vale o do plano. */
  discount: number | null;
  courtesy: boolean;
  billing_type: string | null;
  next_due_date: string | null;
}
/** Assinatura da conta: troca a que está em vigor. Em Cobranças a conta é escolhida; na página dela, vem fixa. */
export function SubscriptionDrawer({
  plans,
  account,
  draft,
  courtesy,
  title,
  onClose,
}: {
  plans: OdsPlanOption[];
  account?: { id: number; name: string } | null;
  draft?: SubscriptionDraft | null;
  courtesy?: boolean;
  title?: string;
  onClose: () => void;
}) {
  const { run, pending, errors } = useOdsAction();
  const planOf = (id: string | number | null | undefined) => plans.find((p) => String(p.id) === String(id));
  const own = (id: string | number | null | undefined) =>
    Math.round(Number(planOf(id)?.price ?? 0) * (planOf(id)?.discount_pct ?? 0)) / 100;
  const [picked, setPicked] = useState<AcOption | null>(
    account ? { id: String(account.id), label: account.name } : null,
  );
  const [form, setForm] = useState(() => {
    const plan = planOf(draft?.plan_id);
    return {
      plan_id: plan ? String(plan.id) : '',
      discount: (draft?.discount ?? own(plan?.id)).toFixed(2) as string | null,
      courtesy: courtesy || (draft?.courtesy ?? false),
      billing_type: ODS_BILLING_TYPES.some((t) => t.value === draft?.billing_type)
        ? draft!.billing_type!
        : 'UNDEFINED',
      next_due_date:
        draft?.next_due_date && draft.next_due_date >= todayIso() ? draft.next_due_date : todayIso(),
    };
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const pct = planOf(form.plan_id)?.discount_pct;
  const hint = !pct
    ? 'Por ciclo, sobre o preço do plano.'
    : Number(form.discount ?? 0) === own(form.plan_id)
      ? `Preenchido com o desconto do plano (${pct}%).`
      : `Por ciclo. O desconto do plano é de ${money(own(form.plan_id))} (${pct}%).`;
  return (
    <FormModal
      open
      placement="drawer"
      onClose={onClose}
      title={title ?? (account ? `Assinatura · ${account.name}` : 'Nova assinatura')}
      confirmLabel="Salvar assinatura"
      loading={pending}
      onConfirm={() =>
        void run('POST', '/cobrancas/assinatura', {
          ...form,
          account_id: picked ? Number(picked.id) : null,
          plan_id: form.plan_id ? Number(form.plan_id) : null,
          discount: Number(form.discount ?? 0),
        }).then((ok) => ok && onClose())
      }
    >
      {!account && (
        <Field label="Conta" required error={errors.account_id}>
          <Autocomplete
            value={picked}
            onChange={setPicked}
            load={loadOdsAccounts}
            placeholder="Nome, e-mail ou CNPJ da conta"
          />
        </Field>
      )}
      <Field label="Plano" required error={errors.plan_id}>
        <Select
          value={form.plan_id}
          placeholder="Selecione"
          onChange={(e) => set({ plan_id: e.target.value, discount: own(e.target.value).toFixed(2) })}
          options={plans.map((p) => ({
            value: String(p.id),
            label: `${p.name} · ${money(p.price)}/${p.cycle === 'yearly' ? 'ano' : 'mês'}${p.discount_pct ? ` (${p.discount_pct}% de desconto)` : ''}`,
          }))}
        />
      </Field>
      <Switch
        checked={form.courtesy}
        onChange={(v) => set({ courtesy: v })}
        label="Cortesia: a conta usa o plano sem pagar"
      />
      <Field label="Desconto" error={errors.discount} hint={hint}>
        <MoneyInput value={form.discount} onChange={(v) => set({ discount: v })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Forma de pagamento" error={errors.billing_type}>
          <Select
            value={form.billing_type}
            onChange={(e) => set({ billing_type: e.target.value })}
            options={ODS_BILLING_TYPES}
          />
        </Field>
        <Field label="Primeiro vencimento" error={errors.next_due_date}>
          <CalendarInput type="date" value={form.next_due_date} onChange={(v) => set({ next_due_date: v })} />
        </Field>
      </div>
      <p className="m-0 text-sm text-muted-foreground">
        A assinatura em vigor da conta é trocada por esta. Se o meio de pagamento recusar ou não responder,
        nada muda na conta.
      </p>
    </FormModal>
  );
}

/** Cobrança avulsa. Na página da conta, a conta vem fixa. */
export function OneOffDrawer({
  account,
  onClose,
}: {
  account?: { id: number; name: string } | null;
  onClose: () => void;
}) {
  const { run, pending, errors } = useOdsAction();
  const [picked, setPicked] = useState<AcOption | null>(
    account ? { id: String(account.id), label: account.name } : null,
  );
  const [form, setForm] = useState({
    description: '',
    value: null as string | null,
    due_date: todayIso(),
    billing_type: 'UNDEFINED',
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  return (
    <FormModal
      open
      placement="drawer"
      onClose={onClose}
      title={account ? `Cobrança avulsa · ${account.name}` : 'Cobrança avulsa'}
      confirmLabel="Criar cobrança"
      loading={pending}
      onConfirm={() =>
        void run('POST', '/cobrancas/avulsa', {
          ...form,
          account_id: picked ? Number(picked.id) : null,
        }).then((ok) => ok && onClose())
      }
    >
      {!account && (
        <Field label="Conta" required error={errors.account_id}>
          <Autocomplete
            value={picked}
            onChange={setPicked}
            load={loadOdsAccounts}
            placeholder="Nome, e-mail ou CNPJ da conta"
          />
        </Field>
      )}
      <Field label="Descrição" required error={errors.description}>
        <TextInput
          value={form.description}
          placeholder="Ex.: Implantação e treinamento"
          onChange={(e) => set({ description: e.target.value })}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Valor" required error={errors.value}>
          <MoneyInput value={form.value} onChange={(v) => set({ value: v })} />
        </Field>
        <Field label="Vencimento" required error={errors.due_date}>
          <CalendarInput type="date" value={form.due_date} onChange={(v) => set({ due_date: v })} />
        </Field>
      </div>
      <Field label="Forma de pagamento" error={errors.billing_type}>
        <Select
          value={form.billing_type}
          onChange={(e) => set({ billing_type: e.target.value })}
          options={ODS_BILLING_TYPES}
        />
      </Field>
    </FormModal>
  );
}

/** Mover vários usuários para outra conta. */
export function MoveUsersModal({
  count,
  loading,
  onMove,
  onClose,
}: {
  count: number;
  loading?: boolean;
  onMove: (accountId: number) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<AcOption | null>(null);
  const label = useMemo(
    () => (count === 1 ? '1 usuário vai' : `${count.toLocaleString('pt-BR')} usuários vão`),
    [count],
  );
  return (
    <FormModal
      open
      onClose={onClose}
      title="Mover para outra conta"
      confirmLabel="Mover"
      loading={loading}
      disabled={!picked}
      onConfirm={() => picked && onMove(Number(picked.id))}
    >
      <p className="m-0 text-sm">
        {label} para a conta escolhida. {MOVE_EFFECT.join(' ')}
      </p>
      <Field label="Conta de destino" required>
        <Autocomplete
          value={picked}
          onChange={setPicked}
          load={loadOdsAccounts}
          placeholder="Nome, e-mail ou CNPJ da conta"
        />
      </Field>
    </FormModal>
  );
}

export const MoreButton = ({ onClick, children }: { onClick: () => void; children: string }) => (
  <Button size="sm" variant="ghost" onClick={onClick}>
    {children}
  </Button>
);
