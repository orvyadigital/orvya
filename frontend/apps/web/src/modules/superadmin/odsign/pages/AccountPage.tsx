import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Avatar,
  BackLink,
  Badge,
  Banner,
  Button,
  Card,
  COLUMN_WIDTH,
  DescriptionList,
  EmptyState,
  Icon,
  Table,
  Tabs,
  type Column,
  type MenuItem,
} from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { date, money, relative } from '@/lib/format';
import { HeroHeader, useUrlTab } from '../../kit';
import { useSaPerms } from '../../ui';
import { useOds, useOdsAction, useOdsPage } from '../client';
import { odsPath } from '../paths';
import { OdsBadge, OdsLoad, useOdsConfirm } from '../ui';
import {
  odsBillingTone,
  odsPaymentStatus,
  odsUserStatus,
  useOdsAccountActions,
  useOdsPaymentActions,
  useOdsUserActions,
} from '../shared/actions';
import {
  AccountDrawer,
  ExtendModal,
  ImpersonateModal,
  MoreButton,
  OneOffDrawer,
  SubscriptionDrawer,
  UserDrawer,
  type ExtendTarget,
} from '../shared/drawers';
import {
  ActionsMenu,
  FeatureOverrides,
  OdsTimeline,
  UsageMeter,
  type OdsTimelineItem,
} from '../shared/panels';
import type {
  OdsCan,
  OdsFeatureRow,
  OdsImpersonateTarget,
  OdsOption,
  OdsPayment,
  OdsPlanOption,
  OdsSituation,
  OdsUserRow,
} from '../shared/types';

interface Subscription {
  status: string;
  status_label: string;
  value: number;
  next_due_date: string | null;
  trial_ends_at: string | null;
  canceled_at: string | null;
  ends_at: string | null;
  plan_id: number | null;
  discount: number;
  courtesy: boolean;
  billing_type: string | null;
  cycle: string | null;
}
interface Account {
  id: number;
  name: string;
  document: string | null;
  email: string | null;
  status: string;
  plan: string | null;
  plan_id: number | null;
  custom_limits: Record<string, number | null>;
  created_at: string;
  suspended_at: string | null;
  admin: OdsImpersonateTarget | null;
  subscription: Subscription | null;
  mrr: number | null;
  situation: OdsSituation;
  last_access_at: string | null;
  trial_ended: boolean;
  free_until: string | null;
  free_ended: boolean;
  can_extend_free: boolean;
  awaiting_plan: boolean;
  signup_origin: string | null;
}
interface Limit {
  used: number;
  limit: number | null;
}
interface UsageBilling {
  kind: 'usage' | 'overage' | null;
  envelopes: number;
  amount: number;
  open: number;
  card: string | null;
  cap: number | null;
  balance: { open: number; carried: number; current: number; total: number };
  must_settle: boolean;
}
interface Props {
  account: Account;
  usage: {
    users: number;
    max_users: number | null;
    envelopes_month: number;
    envelopes_total: number;
    max_envelopes_month: number | null;
    storage_mb: number;
    whatsapp_month: number;
    max_whatsapp_month: number | null;
    sms_month: number;
    max_sms_month: number | null;
    links: { links: Limit; custom: Limit } | null;
  };
  users: OdsUserRow[];
  payments: OdsPayment[];
  featureRows: OdsFeatureRow[];
  timeline: OdsTimelineItem[];
  plans: OdsOption[];
  subscriptionPlans: OdsPlanOption[];
  usageBilling: UsageBilling | null;
  roles: Record<string, string>;
  can: OdsCan;
}

const envelopes = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'envelope' : 'envelopes'}`;

/** O aviso mais importante sobre o que acontece com a conta (envios parados, cancelamento). */
function planNote(a: Account): { tone: 'warning' | 'info'; text: string } | null {
  if (a.awaiting_plan)
    return {
      tone: 'warning',
      text: 'Envios parados até contratar um plano pago: a conta entra, vê e baixa tudo e, ao pagar, volta a enviar sozinha.',
    };
  if (a.subscription?.canceled_at)
    return {
      tone: 'info',
      text: 'Sem renovação: o cliente pode desfazer até o último dia. Depois, a conta vai para o plano gratuito, se os dias grátis ainda valerem, ou para de enviar até contratar um plano.',
    };
  if (a.trial_ended && !a.subscription)
    return { tone: 'warning', text: 'Sem plano gratuito para voltar: envios pausados até a conta assinar.' };
  if (a.free_ended)
    return {
      tone: 'warning',
      text: 'O plano gratuito não renova: envios pausados até a conta contratar um plano pago.',
    };
  return null;
}
/** Próximo marco da conta: fim do teste, do plano cancelado, o vencimento ou o fim dos dias grátis. */
function nextDate(a: Account): { label: string; value: string } {
  const s = a.subscription;
  if (s?.status === 'trial') return { label: 'Teste até', value: date(s.trial_ends_at) };
  if (s?.canceled_at) return { label: 'Plano até', value: date(s.ends_at) };
  if (s?.next_due_date && s.status !== 'courtesy')
    return { label: 'Próximo vencimento', value: date(s.next_due_date) };
  if (a.free_until) return { label: 'Dias grátis até', value: date(a.free_until) };
  return { label: 'Próximo vencimento', value: '—' };
}

const TABS = ['overview', 'users', 'features', 'billing', 'activity'] as const;

export default function AccountPage() {
  const { id } = useParams();
  const q = useOdsPage<Props>(`/contas/${id}`);
  return <OdsLoad query={q}>{(p) => <AccountDetail key={p.account.id} {...p} />}</OdsLoad>;
}

function AccountDetail({
  account: a,
  usage,
  users,
  payments,
  featureRows,
  timeline,
  plans,
  subscriptionPlans,
  usageBilling,
  roles,
  can,
}: Props) {
  const [tab, setTab] = useUrlTab(TABS);
  const { canWrite } = useOds();
  const { canBillingRead, canPlatform } = useSaPerms();
  const navigate = useNavigate();
  const accountActions = useOdsAccountActions();
  const userActions = useOdsUserActions();
  const paymentActions = useOdsPaymentActions();
  const { run, pending } = useOdsAction();
  const ask = useOdsConfirm();
  const [open, setOpen] = useState<'edit' | 'plan' | 'courtesy' | 'charge' | null>(null);
  const [editingUser, setEditingUser] = useState<OdsUserRow | 'new' | null>(null);
  const [impersonating, setImpersonating] = useState<OdsImpersonateTarget | null>(null);
  const [extending, setExtending] = useState<ExtendTarget | null>(null);
  const s = a.subscription;
  const next = nextDate(a);
  const note = planNote(a);
  const canUsers = can.users && canWrite;
  // A cobrança pede os dois lados: o módulo da pessoa no ODSign e a área Cobrança deste painel.
  const seesBilling = can.billing && canBillingRead;
  const canBilling = seesBilling && canWrite;
  // O suporte, que só consulta, também tem o menu: é por ele que se abre o acesso de atendimento.
  const items: MenuItem[] = [
    { label: 'Trocar plano', hidden: !canBilling, onClick: () => setOpen('plan') },
    {
      label: 'Dar cortesia',
      hidden: !canBilling || s?.status === 'courtesy',
      onClick: () => setOpen('courtesy'),
    },
    {
      label: 'Estender teste',
      hidden: !canWrite || s?.status !== 'trial',
      onClick: () => setExtending({ type: 'trial', accountId: a.id, until: s?.trial_ends_at ?? null }),
    },
    {
      label: 'Estender dias grátis',
      hidden: !canWrite || !a.can_extend_free,
      onClick: () =>
        setExtending({ type: 'free', accountId: a.id, until: a.free_until, reactivates: a.awaiting_plan }),
    },
    { separator: true },
    {
      label: a.admin?.refusal ? 'Acessar para atendimento (conta suspensa)' : 'Acessar para atendimento',
      hidden: !a.admin,
      disabled: !!a.admin?.refusal,
      onClick: () => setImpersonating(a.admin),
    },
    { label: 'Editar dados da conta', hidden: !canWrite, onClick: () => setOpen('edit') },
    {
      label: 'Ver usuários na lista geral',
      hidden: !can.users,
      onClick: () => navigate(odsPath.users({ account: a.id })),
    },
    {
      label: 'Ver tudo nas atividades',
      hidden: !canPlatform,
      onClick: () => navigate(odsPath.activity({ account: a.id, period: 'all' })),
    },
    { separator: true },
    {
      label: a.status === 'active' ? 'Suspender conta' : 'Reativar conta',
      hidden: !canWrite,
      danger: a.status === 'active',
      onClick: () => void (a.status === 'active' ? accountActions.suspend(a) : accountActions.reactivate(a)),
    },
    {
      label: 'Excluir conta',
      hidden: !canWrite,
      danger: true,
      onClick: () =>
        void accountActions
          .remove(a, usageBilling?.must_settle ? usageBilling.balance.total : 0)
          .then((ok) => ok && navigate(odsPath.accounts())),
    },
  ];
  const settle = async () => {
    if (!usageBilling) return;
    const { current, carried, open: due } = usageBilling.balance;
    if (
      await ask({
        title: `Cobrar já o uso de ${a.name}?`,
        details: [
          { label: 'Neste mês, até agora', value: money(current) },
          ...(carried ? [{ label: 'De meses anteriores', value: money(carried) }] : []),
          ...(due ? [{ label: 'Faturas em aberto', value: money(due) }] : []),
        ],
        body: [
          'A fatura deste mês fecha agora, sem esperar o dia 1º, e tudo é cobrado no cartão guardado.',
          'Use quando a conta vai ser excluída: os envelopes enviados depois disso entram na fatura seguinte.',
        ],
        confirm: 'Fechar e cobrar',
      })
    )
      await run('POST', `/cobrancas/uso/conta/${a.id}/cobrar`);
  };
  const person = (u: OdsUserRow) => {
    // Quem é da equipe não tem perfil em Usuários: a página dele é a Equipe.
    const to = u.is_superadmin ? can.team && odsPath.team({ user: u.id }) : can.users && odsPath.user(u.id);
    return to ? (
      <Link to={to} className="font-medium text-foreground no-underline hover:underline">
        {u.name}
      </Link>
    ) : (
      <span className="font-medium">{u.name}</span>
    );
  };
  const userColumns: Column<OdsUserRow>[] = [
    {
      key: 'name',
      header: 'Usuário',
      width: COLUMN_WIDTH.primary,
      render: (u) => (
        <div className="flex items-center gap-3">
          <Avatar name={u.name} src={u.avatar_url ?? undefined} decorative />
          <div className="min-w-0">
            {person(u)} {u.is_superadmin && <Badge tone="primary">Equipe</Badge>}
            <p className="m-0 truncate text-xs text-muted-foreground">{u.email}</p>
          </div>
        </div>
      ),
    },
    { key: 'role', header: 'Papel', render: (u) => roles[u.role] ?? u.role },
    {
      key: 'status',
      header: 'Situação',
      width: COLUMN_WIDTH.status,
      render: (u) => <OdsBadge tone={odsUserStatus(u).tone}>{odsUserStatus(u).label}</OdsBadge>,
    },
    {
      key: 'login',
      header: 'Último acesso',
      hideBelow: 'lg',
      render: (u) => (
        <span className="text-muted-foreground">{u.last_login_at ? relative(u.last_login_at) : 'Nunca'}</span>
      ),
    },
  ];
  const paymentColumns: Column<OdsPayment>[] = [
    { key: 'due', header: 'Vencimento', width: COLUMN_WIDTH.date, render: (x) => date(x.due_date) },
    { key: 'description', header: 'Descrição', render: (x) => x.description ?? '—' },
    { key: 'value', header: 'Valor', align: 'right', render: (x) => money(x.value) },
    {
      key: 'status',
      header: 'Situação',
      width: COLUMN_WIDTH.status,
      render: (x) => <OdsBadge tone={odsBillingTone(x.status)}>{odsPaymentStatus(x)}</OdsBadge>,
    },
  ];
  const subscriptionRows: [string, React.ReactNode][] = [
    ['Plano', a.plan ?? 'Sem plano'],
    ...(Object.values(a.custom_limits ?? {}).some((v) => v !== null)
      ? [['Limites', 'próprios desta conta'] as [string, string]]
      : []),
    ['Assinatura', s?.status_label ?? (a.trial_ended ? 'teste grátis encerrado' : 'nenhuma')],
    ...(a.free_until
      ? [
          [
            'Dias grátis',
            `${a.free_ended || a.awaiting_plan ? 'encerrados em' : 'até'} ${date(a.free_until)}`,
          ] as [string, string],
        ]
      : []),
    ...(s?.canceled_at ? [['Cancelada pelo cliente', date(s.canceled_at)] as [string, string]] : []),
    ...(s && s.status !== 'trial' && !s.canceled_at
      ? [
          ['Valor', `${money(s.value)}${s.cycle ? `/${s.cycle === 'yearly' ? 'ano' : 'mês'}` : ''}`] as [
            string,
            string,
          ],
        ]
      : []),
    [next.label, next.value],
    ['Envelopes enviados', `${usage.envelopes_total.toLocaleString('pt-BR')} no total`],
    ...(a.signup_origin ? [['Origem do cadastro', a.signup_origin] as [string, string]] : []),
  ];
  return (
    <>
      <HeroHeader
        back={<BackLink to={odsPath.accounts()} label="Contas e usuários" />}
        title={a.name}
        badges={
          <>
            <OdsBadge tone={a.situation.tone}>{a.situation.label}</OdsBadge>
            {a.plan && <Badge tone="info">{a.plan}</Badge>}
          </>
        }
        details={[
          { icon: 'envelope', text: a.email ?? 'sem e-mail' },
          ...(a.document ? [{ icon: 'id-card' as const, text: a.document }] : []),
          { icon: 'calendar', text: `Cliente desde ${date(a.created_at)}` },
        ]}
        alert={
          a.situation.reason
            ? `${a.situation.reason}${a.status === 'suspended' && a.suspended_at ? ` · ${relative(a.suspended_at)}` : ''}`
            : undefined
        }
        actions={<ActionsMenu items={items} loading={accountActions.pending || pending} />}
        facts={[
          {
            icon: 'dollar-sign',
            label: 'Receita por mês',
            value: s?.courtesy || s?.status === 'courtesy' ? 'Cortesia' : a.mrr === null ? '—' : money(a.mrr),
          },
          { icon: 'calendar-check', label: next.label, value: next.value },
          {
            icon: 'file-signature',
            label: 'Envelopes no mês',
            value: `${usage.envelopes_month.toLocaleString('pt-BR')}${usage.max_envelopes_month === null ? '' : ` de ${usage.max_envelopes_month.toLocaleString('pt-BR')}`}`,
          },
          {
            icon: 'clock',
            label: 'Último acesso',
            value: a.last_access_at ? relative(a.last_access_at) : 'Nunca',
          },
        ]}
      />
      <Tabs
        ariaLabel="Seções da conta"
        className="mb-5"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'overview', label: 'Visão geral', icon: <Icon name="id-card" /> },
          { key: 'users', label: 'Usuários', icon: <Icon name="users" />, count: users.length },
          { key: 'features', label: 'Funções', icon: <Icon name="check-square" /> },
          { key: 'billing', label: 'Faturas', icon: <Icon name="receipt" />, count: payments.length },
          { key: 'activity', label: 'Atividades', icon: <Icon name="history" /> },
        ]}
      />
      {tab === 'overview' && (
        <>
          {note && (
            <div className="mb-5">
              <Banner tone={note.tone}>{note.text}</Banner>
            </div>
          )}
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            <UsageMeter label="Usuários" value={usage.users} max={usage.max_users} />
            <UsageMeter
              label="Envelopes no mês"
              value={usage.envelopes_month}
              max={usage.max_envelopes_month}
            />
            <UsageMeter label="WhatsApp no mês" value={usage.whatsapp_month} max={usage.max_whatsapp_month} />
            <UsageMeter label="SMS no mês" value={usage.sms_month} max={usage.max_sms_month} />
            {usage.links && (
              <>
                <UsageMeter
                  label="Links curtos no mês"
                  value={usage.links.links.used}
                  max={usage.links.links.limit}
                />
                <UsageMeter
                  label="Finais personalizados"
                  value={usage.links.custom.used}
                  max={usage.links.custom.limit}
                />
              </>
            )}
            <UsageMeter label="Armazenamento" value={usage.storage_mb} max={null} unit="MB" />
          </div>
          <div className="grid items-start gap-5 lg:grid-cols-2 xl:grid-cols-3">
            <Card
              title="Plano e assinatura"
              rows={subscriptionRows}
              action={canBilling && <MoreButton onClick={() => setOpen('plan')}>Trocar plano</MoreButton>}
            />
            <Card
              title="Pessoas"
              action={users.length > 0 && <MoreButton onClick={() => setTab('users')}>Ver todos</MoreButton>}
            >
              {users.length ? (
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                  {users.slice(0, 5).map((u) => (
                    <li key={u.id} className="flex items-center gap-3">
                      <Avatar name={u.name} src={u.avatar_url ?? undefined} decorative />
                      <div className="min-w-0 flex-1 text-sm">
                        {person(u)} {u.is_superadmin && <Badge tone="primary">Equipe</Badge>}
                        <p className="m-0 truncate text-xs text-muted-foreground">
                          {roles[u.role]} · {u.last_login_at ? relative(u.last_login_at) : 'nunca acessou'}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-sm text-muted-foreground">Nenhum usuário nesta conta.</p>
              )}
            </Card>
            <Card
              title="Atividades recentes"
              wrapperClassName="lg:col-span-2 xl:col-span-1"
              action={
                timeline.length > 0 && <MoreButton onClick={() => setTab('activity')}>Ver tudo</MoreButton>
              }
            >
              <OdsTimeline items={timeline.slice(0, 5)} />
            </Card>
          </div>
        </>
      )}
      {tab === 'users' && (
        <>
          {canUsers && (
            <div className="mb-3 flex justify-end">
              <AddButton label="Adicionar usuário" onClick={() => setEditingUser('new')} />
            </div>
          )}
          <Table
            caption="Usuários da conta"
            columns={userColumns}
            rows={users}
            rowKey={(u) => String(u.id)}
            getRowLabel={(u) => u.name}
            rowMenu={
              can.users
                ? (u) =>
                    u.is_superadmin
                      ? []
                      : userActions.menu(u, {
                          detail: true,
                          edit: () => setEditingUser(u),
                          impersonate: setImpersonating,
                        })
                : undefined
            }
            rowMenuLabel={(u) => `Ações para ${u.name}`}
            empty={<EmptyState compact illustration="team" title="Nenhum usuário nesta conta" />}
          />
        </>
      )}
      {tab === 'features' && (
        <FeatureOverrides
          title="Funções da conta"
          hint="Herdar segue o plano ou o padrão da plataforma. O ajuste de uma pessoa fica no perfil dela."
          rows={featureRows}
          scope="account"
          plan={a.plan}
          loading={pending}
          onSave={async (changed) =>
            !!(await run('PUT', `/contas/${a.id}`, {
              features: Object.fromEntries(
                Object.entries(changed).map(([k, v]) => [k, v === 'inherit' ? null : v === 'on']),
              ),
            }))
          }
        />
      )}
      {tab === 'billing' && (
        <>
          {usageBilling && (
            <Card
              wrapperClassName="mb-5"
              title={
                usageBilling.kind === 'usage'
                  ? 'Pague pelo uso'
                  : usageBilling.kind === 'overage'
                    ? 'Excedente'
                    : 'Uso por envelope'
              }
              action={
                canBilling &&
                usageBilling.balance.total > 0 && (
                  <Button size="sm" variant="outline" loading={pending} onClick={() => void settle()}>
                    Cobrar já o uso
                  </Button>
                )
              }
            >
              <DescriptionList
                items={[
                  [
                    'Neste mês, até agora',
                    `${money(usageBilling.amount)} · ${envelopes(usageBilling.envelopes)}`,
                  ],
                  ['Faturas em aberto', money(usageBilling.open)],
                  ['Limite por mês', usageBilling.cap === null ? 'sem limite' : envelopes(usageBilling.cap)],
                  ['Cartão', usageBilling.card ?? 'sem cartão'],
                ]}
              />
            </Card>
          )}
          {seesBilling && (
            <div className="mb-3 flex flex-wrap items-center justify-end gap-3">
              <Link to={odsPath.billing({ account: a.id })}>Ver em Cobranças</Link>
              {canBilling && <AddButton label="Cobrança avulsa" onClick={() => setOpen('charge')} />}
            </div>
          )}
          <Table
            caption="Cobranças da conta"
            columns={paymentColumns}
            rows={payments}
            rowKey={(x) => String(x.id)}
            getRowLabel={(x) => `cobrança de ${date(x.due_date)}`}
            rowMenu={canBilling ? (x) => paymentActions.menu(x, { email: a.email }) : undefined}
            rowMenuLabel={(x) => `Ações da cobrança de ${date(x.due_date)}`}
            empty={<EmptyState compact title="Nenhuma cobrança" />}
          />
        </>
      )}
      {tab === 'activity' && (
        <Card
          title="Atividades da conta"
          action={
            canPlatform && (
              <Link to={odsPath.activity({ account: a.id, period: 'all' })}>Ver tudo nas atividades</Link>
            )
          }
        >
          <OdsTimeline items={timeline} />
        </Card>
      )}
      {open === 'edit' && <AccountDrawer account={a} plans={plans} onClose={() => setOpen(null)} />}
      {(open === 'plan' || open === 'courtesy') && (
        <SubscriptionDrawer
          plans={subscriptionPlans}
          account={a}
          courtesy={open === 'courtesy'}
          title={open === 'courtesy' ? `Dar cortesia · ${a.name}` : `Trocar plano · ${a.name}`}
          // Em teste e na cortesia não há desconto combinado: vale o do plano, como em quem ainda não tem assinatura.
          draft={
            s
              ? { ...s, discount: s.courtesy || s.status === 'trial' ? null : s.discount }
              : {
                  plan_id: a.plan_id,
                  discount: null,
                  courtesy: false,
                  billing_type: null,
                  next_due_date: null,
                }
          }
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'charge' && <OneOffDrawer account={a} onClose={() => setOpen(null)} />}
      {editingUser && (
        <UserDrawer
          user={editingUser === 'new' ? null : editingUser}
          roles={roles}
          account={a}
          fixed
          onClose={() => setEditingUser(null)}
        />
      )}
      {impersonating && <ImpersonateModal target={impersonating} onClose={() => setImpersonating(null)} />}
      {extending && <ExtendModal target={extending} onClose={() => setExtending(null)} />}
    </>
  );
}
