import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Autocomplete,
  Avatar,
  Badge,
  Banner,
  Button,
  COLUMN_WIDTH,
  EmptyState,
  Field,
  FormModal,
  masks,
  PasswordInput,
  Segmented,
  Switch,
  Table,
  TextInput,
  type AcOption,
  type Column,
} from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { odsData, useOds, useOdsAction, useOdsPage } from '../client';
import { odsPath } from '../paths';
import { OdsLoad } from '../ui';
import { useOdsAsk } from '../shared/actions';
import { useSaPerms } from '../../ui';

interface Member {
  id: number;
  name: string;
  email: string;
  avatar_url: string | null;
  status: string;
  account: string | null;
  last_login_at: string | null;
  sessions: number;
  me: boolean;
  modules: Record<string, boolean>;
}
interface Module {
  key: string;
  name: string;
  description: string;
}
interface Candidate {
  id: number;
  name: string;
  email: string;
  account: string | null;
}
interface Props {
  members: Member[];
  modules: Module[];
  /** Quem veio em `?add=`, se puder entrar na equipe. */
  candidate: Candidate | null;
}
interface Preset {
  label: string;
  modules: string[];
}

const PASSWORD_MIN = 6;
const TEAM = 'superadmin.team';

const presetsOf = (modules: Module[]): Preset[] => [
  { label: 'Acesso total', modules: modules.map((m) => m.key) },
  { label: 'Suporte', modules: ['superadmin.accounts', 'superadmin.users'] },
  { label: 'Financeiro', modules: ['superadmin.accounts', 'superadmin.plans', 'superadmin.billing'] },
  { label: 'Operações', modules: ['superadmin.integrations', 'superadmin.system'] },
];
const enabledOf = (access: Record<string, boolean>) => Object.keys(access).filter((key) => access[key]);
/** O perfil pronto dos módulos ligados; nenhum: a pessoa tem um acesso só dela. */
const presetOf = (presets: Preset[], access: Record<string, boolean>) => {
  const own = enabledOf(access);
  return presets.find((p) => p.modules.length === own.length && p.modules.every((key) => own.includes(key)))
    ?.label;
};
const accessName = (modules: Module[], access: Record<string, boolean>) =>
  presetOf(presetsOf(modules), access) ?? 'Personalizado';

/** Equipe do ODSign: quem cuida dele neste painel e em quais módulos. */
export default function TeamPanel() {
  // `?user=` abre as permissões da pessoa e `?add=` (o código dela, ou `new`), o Adicionar à equipe.
  const [params, setParams] = useSearchParams();
  const add = params.get('add');
  const q = useOdsPage<Props>('/equipe', add && add !== 'new' ? { add } : undefined);
  const { canWrite } = useOds();
  const { canPlatform } = useSaPerms();
  const navigate = useNavigate();
  const show = (next: { user?: number; add?: string }) =>
    setParams(
      (previous) => {
        const query = new URLSearchParams(previous);
        query.delete('user');
        query.delete('add');
        for (const [key, value] of Object.entries(next)) query.set(key, String(value));
        return query;
      },
      { replace: true },
    );
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-sm text-muted-foreground">
          Quem cuida do ODSign e em quais módulos. A pessoa entra neste painel pela aba Console e Orvya.
        </p>
        {canWrite && <AddButton label="Adicionar membro" onClick={() => show({ add: 'new' })} />}
      </div>
      <OdsLoad query={q}>
        {({ members, modules, candidate }) => {
          const editing = members.find((m) => String(m.id) === params.get('user'));
          const promoting = candidate && String(candidate.id) === add ? candidate : null;
          const columns: Column<Member>[] = [
            {
              key: 'name',
              header: 'Membro',
              width: COLUMN_WIDTH.secondary,
              render: (m) => (
                <div className="flex items-center gap-3">
                  <Avatar name={m.name} src={m.avatar_url ?? undefined} decorative />
                  <div className="min-w-0">
                    <span className="font-medium">{m.name}</span> {m.me && <Badge tone="info">Você</Badge>}{' '}
                    {m.status !== 'active' && <Badge tone="danger">Bloqueado</Badge>}
                    <p className="m-0 truncate text-xs text-muted-foreground">{m.email}</p>
                  </div>
                </div>
              ),
            },
            {
              key: 'access',
              header: 'Acesso',
              render: (m) => (
                <div>
                  <span className="text-sm">{accessName(modules, m.modules)}</span>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {modules.map((mod) => {
                      const on = m.modules[mod.key];
                      return (
                        <Badge
                          key={mod.key}
                          tone={on ? 'primary' : 'neutral'}
                          title={mod.description}
                          className={on ? undefined : 'line-through'}
                        >
                          {mod.name}
                          <span className="sr-only">{on ? ' (com acesso)' : ' (sem acesso)'}</span>
                        </Badge>
                      );
                    })}
                  </div>
                </div>
              ),
            },
            {
              key: 'login',
              header: 'Último acesso',
              width: COLUMN_WIDTH.dateTime,
              render: (m) => (
                <span className="whitespace-nowrap">
                  {m.last_login_at ? dateTime(m.last_login_at) : 'Nunca'}
                </span>
              ),
            },
            {
              key: 'sessions',
              header: 'Sessões ativas',
              align: 'right',
              hideBelow: 'xl',
              render: (m) => m.sessions.toLocaleString('pt-BR'),
            },
          ];
          return (
            <>
              <Table
                caption="Equipe do ODSign"
                columns={columns}
                rows={members}
                rowKey={(m) => String(m.id)}
                getRowLabel={(m) => m.name}
                rowMenu={(m) => [
                  { label: 'Permissões', hidden: !canWrite, onClick: () => show({ user: m.id }) },
                  {
                    label: 'Ver atividade',
                    hidden: !canPlatform,
                    onClick: () => navigate(odsPath.activity({ actor: m.id })),
                  },
                ]}
                rowMenuLabel={(m) => `Ações para ${m.name}`}
                empty={<EmptyState compact illustration="team" title="Ninguém na equipe" />}
              />
              <p className="mt-3 mb-0 text-xs text-muted-foreground">
                A equipe fica fora da lista de usuários das contas e do acesso de atendimento.
              </p>
              {canWrite && editing && (
                <PermissionsDrawer
                  key={editing.id}
                  member={editing}
                  modules={modules}
                  onClose={() => show({})}
                />
              )}
              {canWrite && (add === 'new' || promoting) && (
                <AddDrawer key={add} candidate={promoting} modules={modules} onClose={() => show({})} />
              )}
            </>
          );
        }}
      </OdsLoad>
    </>
  );
}

/** Os perfis prontos e a chave de cada módulo. `locked`: o módulo que não se desliga (o próprio acesso à Equipe). */
function ModuleAccess({
  modules,
  value,
  locked,
  onChange,
}: {
  modules: Module[];
  value: Record<string, boolean>;
  locked?: string;
  onChange: (value: Record<string, boolean>) => void;
}) {
  const presets = presetsOf(modules);
  const current = presetOf(presets, value);
  const custom = !current && enabledOf(value).length > 0;
  return (
    <>
      <Field
        label="Perfil de acesso"
        hint={custom ? 'Personalizado: os módulos escolhidos não são os de nenhum perfil pronto.' : undefined}
      >
        <div role="group" aria-label="Perfil de acesso" className="flex flex-wrap gap-2">
          {presets.map((p) => (
            <Button
              key={p.label}
              size="sm"
              variant={current === p.label ? 'default' : 'outline'}
              aria-pressed={current === p.label}
              onClick={() =>
                onChange(
                  Object.fromEntries(
                    modules.map((m) => [
                      m.key,
                      p.modules.includes(m.key) || (m.key === locked && !!value[m.key]),
                    ]),
                  ),
                )
              }
            >
              {p.label}
            </Button>
          ))}
        </div>
      </Field>
      <Field
        label="Módulos"
        hint="O Início, as Funções e as Atividades ficam sempre disponíveis para a equipe."
      >
        <ul className="m-0 list-none divide-y divide-border rounded-lg border border-solid border-border p-0">
          {modules.map((m) => (
            <li key={m.key} className="px-4 py-3">
              <Switch
                checked={!!value[m.key]}
                disabled={m.key === locked}
                onChange={(on) => onChange({ ...value, [m.key]: on })}
                label={
                  <>
                    <span className="block text-sm font-medium">{m.name}</span>
                    <span className="block text-xs text-muted-foreground">{m.description}</span>
                  </>
                }
              />
            </li>
          ))}
        </ul>
      </Field>
    </>
  );
}

function PermissionsDrawer({
  member: m,
  modules,
  onClose,
}: {
  member: Member;
  modules: Module[];
  onClose: () => void;
}) {
  const { run, pending } = useOdsAction();
  const { askRun, pending: revoking } = useOdsAsk();
  const [access, setAccess] = useState(m.modules);
  const back = `volta a ser um usuário comum${m.account ? ` da conta ${m.account}` : ''}`;
  const revoke = async () => {
    const ok = await askRun(
      {
        title: `Revogar o acesso de ${m.name}?`,
        details: [
          { label: 'E-mail', value: m.email },
          { label: 'Perfil de acesso', value: accessName(modules, m.modules) },
        ],
        body: [
          `${m.name} deixa de cuidar do ODSign na hora, ${back} e todas as sessões são encerradas.`,
          'Para voltar, adicione a pessoa à equipe de novo.',
        ],
        confirm: 'Revogar acesso',
        danger: true,
      },
      'POST',
      `/equipe/${m.id}/revogar`,
    );
    if (ok) onClose();
  };
  return (
    <FormModal
      open
      placement="drawer"
      onClose={onClose}
      title={`Permissões · ${m.name}`}
      confirmLabel="Salvar permissões"
      loading={pending}
      onConfirm={() =>
        void run('PUT', `/equipe/${m.id}/permissoes`, { modules: enabledOf(access) }).then(
          (ok) => ok && onClose(),
        )
      }
    >
      <ModuleAccess modules={modules} value={access} locked={m.me ? TEAM : undefined} onChange={setAccess} />
      {!m.me && (
        <section
          aria-label="Revogar acesso"
          className="rounded-lg border border-solid border-destructive/30 p-4"
        >
          <h3 className="m-0 text-sm font-semibold">Revogar acesso</h3>
          <p className="mt-1 mb-3 text-sm text-muted-foreground">
            {m.name} {back} e todas as sessões são encerradas.
          </p>
          <Button size="sm" variant="destructive" loading={revoking} onClick={() => void revoke()}>
            Revogar acesso
          </Button>
        </section>
      )}
    </FormModal>
  );
}

const toOption = (c: Candidate): AcOption => ({
  id: String(c.id),
  label: c.name,
  sublabel: `${c.email} · ${c.account ?? 'sem conta'}`,
});
const loadCandidates = async (q: string) =>
  (await api.get<Candidate[]>(odsData('/equipe/candidatos'), { q })).map(toOption);

/** Quem entra (um usuário que já existe ou um acesso novo) e o acesso, que começa vazio: é sempre uma escolha. */
function AddDrawer({
  candidate,
  modules,
  onClose,
}: {
  candidate: Candidate | null;
  modules: Module[];
  onClose: () => void;
}) {
  const { run, pending, errors } = useOdsAction();
  const [mode, setMode] = useState<'promote' | 'create'>('promote');
  const [picked, setPicked] = useState<AcOption | null>(candidate && toOption(candidate));
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [access, setAccess] = useState<Record<string, boolean>>({});
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const enabled = enabledOf(access);
  const missing =
    mode === 'promote' && !picked
      ? 'Busque e escolha o usuário que entra na equipe.'
      : !enabled.length
        ? 'Escolha o perfil de acesso ou ao menos um módulo.'
        : null;
  const submit = () =>
    run('POST', '/equipe', {
      ...(mode === 'promote' ? { user_id: Number(picked?.id) } : form),
      modules: enabled,
    }).then((ok) => ok && onClose());
  return (
    <FormModal
      open
      placement="drawer"
      onClose={onClose}
      title="Adicionar à equipe"
      confirmLabel="Adicionar à equipe"
      loading={pending}
      disabled={!!missing}
      onConfirm={() => void submit()}
    >
      <Segmented
        ariaLabel="Quem adicionar"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'promote', label: 'Usuário existente' },
          { value: 'create', label: 'Novo acesso' },
        ]}
      />
      {mode === 'promote' ? (
        <Field
          label="Usuário"
          required
          error={errors.user_id}
          hint={
            picked?.sublabel ?? 'Digite ao menos 2 letras do nome ou do e-mail. Só aparecem usuários ativos.'
          }
        >
          <Autocomplete
            value={picked}
            onChange={setPicked}
            load={loadCandidates}
            minChars={2}
            placeholder="Buscar usuário por nome ou e-mail"
          />
        </Field>
      ) : (
        <>
          <Field label="Nome" required error={errors.name}>
            <TextInput value={form.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <Field label="E-mail" required error={errors.email}>
            <TextInput type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} />
          </Field>
          <Field label="Celular (WhatsApp, opcional)" error={errors.phone}>
            <TextInput
              type="tel"
              value={form.phone}
              onChange={(e) =>
                set({ phone: e.target.value.startsWith('+') ? e.target.value : masks.phone(e.target.value) })
              }
            />
          </Field>
          <Field
            label="Senha"
            required
            error={errors.password}
            hint={`Mínimo de ${PASSWORD_MIN} caracteres. A pessoa fica na conta interna da plataforma.`}
          >
            <PasswordInput
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => set({ password: e.target.value })}
            />
          </Field>
        </>
      )}
      <ModuleAccess modules={modules} value={access} onChange={setAccess} />
      {missing && <Banner tone="gray">{missing}</Banner>}
    </FormModal>
  );
}
