import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Avatar,
  BackLink,
  Badge,
  Button,
  Card,
  Dropdown,
  EmptyState,
  Icon,
  Table,
  Tabs,
  type Column,
} from '@orvya/ui';
import { date, relative } from '@/lib/format';
import { HeroHeader, useUrlTab } from '../../kit';
import { useOds, useOdsAction, useOdsPage } from '../client';
import { odsPath } from '../paths';
import { OdsBadge, OdsLoad } from '../ui';
import { odsUserStatus, useOdsUserActions } from '../shared/actions';
import { ImpersonateModal, odsPhoneField, UserDrawer } from '../shared/drawers';
import { FeatureOverrides, OdsTimeline } from '../shared/panels';
import type { OdsActivity, OdsCan, OdsFeatureRow, OdsImpersonateTarget, OdsUserRow } from '../shared/types';

interface Session {
  id: string;
  /** App do iPhone ou do Android, com o nome do aparelho em `agent`. */
  app: string | null;
  ip: string | null;
  agent: string;
  last_activity: string | null;
}
interface Props {
  user: OdsUserRow & {
    email_verified_at: string | null;
    timezone: string | null;
    plan: string | null;
    account_status: string | null;
  };
  stats: { sessions: number; envelopes_sent: number; envelopes_month: number };
  sessions: Session[];
  featureRows: OdsFeatureRow[];
  activity: OdsActivity[];
  roles: Record<string, string>;
  can: OdsCan;
}
const browser = (ua: string) =>
  /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Navegador';
const system = (ua: string) =>
  /Windows/.test(ua)
    ? 'Windows'
    : /Android/.test(ua)
      ? 'Android'
      : /iPhone|iPad/.test(ua)
        ? 'iOS'
        : /Mac OS/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : '';

const SESSION_COLUMNS: Column<Session>[] = [
  {
    key: 'device',
    header: 'Dispositivo',
    render: (s) => (s.app ? `${s.app} · ${s.agent}` : `${browser(s.agent)} ${system(s.agent)}`),
  },
  { key: 'ip', header: 'Endereço IP', render: (s) => s.ip ?? '—' },
  { key: 'last', header: 'Última atividade', render: (s) => relative(s.last_activity) },
];

export default function UserPage() {
  const { id } = useParams();
  const q = useOdsPage<Props>(`/usuarios/${id}`);
  return <OdsLoad query={q}>{(p) => <UserDetail key={p.user.id} {...p} />}</OdsLoad>;
}

function UserDetail({ user: u, stats, sessions, featureRows, activity, roles, can }: Props) {
  const [tab, setTab] = useUrlTab(['activity', 'sessions', 'features'] as const);
  const { canWrite } = useOds();
  const actions = useOdsUserActions();
  const { run, pending } = useOdsAction();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [impersonating, setImpersonating] = useState<OdsImpersonateTarget | null>(null);
  const status = odsUserStatus(u);
  return (
    <>
      <HeroHeader
        back={<BackLink to={odsPath.users()} label="Contas e usuários" />}
        title={u.name}
        avatar={<Avatar name={u.name} src={u.avatar_url ?? undefined} decorative />}
        badges={
          <>
            <OdsBadge tone={status.tone}>{status.label}</OdsBadge>
            <Badge tone="info">{roles[u.role] ?? u.role}</Badge>
            {u.is_superadmin && <Badge tone="primary">Equipe</Badge>}
          </>
        }
        details={[
          { icon: 'envelope', text: u.email },
          {
            icon: 'building',
            text:
              u.account_id && can.accounts ? (
                <Link to={odsPath.account(u.account_id)}>{u.account}</Link>
              ) : (
                (u.account ?? 'sem conta')
              ),
          },
        ]}
        facts={[
          {
            icon: 'file-signature',
            label: 'Envelopes no mês',
            value: stats.envelopes_month.toLocaleString('pt-BR'),
          },
          { icon: 'copy', label: 'Envelopes no total', value: stats.envelopes_sent.toLocaleString('pt-BR') },
          { icon: 'desktop', label: 'Sessões ativas', value: stats.sessions },
          {
            icon: 'clock',
            label: 'Último acesso',
            value: u.last_login_at ? relative(u.last_login_at) : 'Nunca',
          },
        ]}
        actions={
          canWrite && (
            <Dropdown
              align="end"
              items={[
                ...actions.menu(u, { edit: () => setEditing(true), impersonate: setImpersonating }),
                { separator: true, hidden: !can.team || u.is_superadmin },
                {
                  label: 'Promover à equipe do ODSign',
                  hidden: !can.team || u.is_superadmin || u.status !== 'active',
                  onClick: () => navigate(odsPath.team({ add: u.id })),
                },
              ]}
              trigger={(props) => (
                <Button {...props} loading={actions.pending}>
                  Ações <Icon name="angle-down" aria-hidden />
                </Button>
              )}
            />
          )
        }
      />
      <Tabs
        ariaLabel="Seções do usuário"
        className="mb-5"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'activity', label: 'Atividades', icon: <Icon name="history" /> },
          { key: 'sessions', label: 'Sessões', icon: <Icon name="desktop" />, count: stats.sessions },
          { key: 'features', label: 'Funções', icon: <Icon name="check-square" /> },
        ]}
      />
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">
          {tab === 'activity' && (
            <Card title="Atividades">
              <OdsTimeline
                items={activity.map((i) => ({ ...i, kind: 'log' as const, at: i.created_at }))}
                empty="Este usuário ainda não tem atividade registrada."
              />
            </Card>
          )}
          {tab === 'sessions' && (
            <>
              {canWrite && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <p className="m-0 text-sm text-muted-foreground">
                    Encerrar desconecta a pessoa de todos os navegadores e dos apps do celular.
                  </p>
                  <Button variant="outline" onClick={() => void actions.endSessions(u)}>
                    Encerrar todas
                  </Button>
                </div>
              )}
              <Table
                caption="Sessões"
                columns={SESSION_COLUMNS}
                rows={sessions}
                rowKey={(s) => s.id}
                empty={<EmptyState compact title="Nenhuma sessão recente" />}
              />
            </>
          )}
          {tab === 'features' && (
            <FeatureOverrides
              title="Funções do usuário"
              hint="O ajuste da pessoa vale sobre o da conta, o do plano e o padrão da plataforma."
              rows={featureRows}
              scope="user"
              plan={u.plan}
              accountId={u.account_id}
              loading={pending}
              onSave={async (features) =>
                !!(await run('PUT', `/usuarios/${u.id}/funcionalidades`, { features }))
              }
            />
          )}
        </div>
        <Card
          title="Detalhes"
          rows={[
            ['Conta', `${u.account ?? '—'}${u.account_status === 'suspended' ? ' (suspensa)' : ''}`],
            ['Plano', u.plan ?? '—'],
            ['Papel', roles[u.role] ?? u.role],
            ['E-mail verificado', u.email_verified_at ? date(u.email_verified_at) : 'não'],
            [
              'Celular',
              u.phone
                ? `${odsPhoneField(u.phone)} (${u.phone_verified ? 'confirmado' : 'não confirmado'})`
                : '—',
            ],
            ['Fuso horário', u.timezone ?? 'padrão'],
            ['Criado em', date(u.created_at)],
            ['Código', u.id],
          ]}
        />
      </div>
      {editing && <UserDrawer user={u} roles={roles} onClose={() => setEditing(false)} />}
      {impersonating && <ImpersonateModal target={impersonating} onClose={() => setImpersonating(null)} />}
    </>
  );
}
