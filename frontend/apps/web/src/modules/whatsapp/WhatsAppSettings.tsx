import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Banner,
  Button,
  Card,
  DescriptionList,
  Dropdown,
  EmptyState,
  Field,
  FormStack,
  Icon,
  IconButton,
  Modal,
  ModalActions,
  MultiAutocomplete,
  ProgressBar,
  RadioGroup,
  Select,
  Skeleton,
  TextInput,
  useConfirm,
  useToast,
  type AcOption,
} from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { api, ApiError, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { useMembers, useTeams } from '@/lib/lookups';
import { ASSISTANTS_KEY, knowledgeApi } from '@/modules/captain/knowledge/api';
import {
  isImporting,
  keys,
  useConnections,
  useMetaTemplates,
  type AiMode,
  type Connection,
  type ConnectionsOverview,
} from './api';
import { loadSdk, openSignup } from './embeddedSignup';
import { fold } from './format';
import { CATEGORY_LABEL, NewTemplateModal, TemplateBadge } from './TemplateModal';

const STATUS: Record<
  Connection['status'],
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  ACTIVE: { label: 'Conectado', tone: 'success' },
  RECONNECT_REQUIRED: { label: 'Conectar de novo', tone: 'danger' },
  DISCONNECTED: { label: 'Desconectado', tone: 'neutral' },
};
const AI_LABEL: Record<AiMode, string> = {
  OFF: 'Desligado',
  SUGGEST: 'Sugere respostas',
  AUTO: 'Responde sozinho',
};
/** Qualidade que a Meta dá ao número, pelas reações dos clientes. */
const QUALITY: Record<string, string> = { GREEN: 'Alta', YELLOW: 'Média', RED: 'Baixa' };

/** Configurações › Integrações › WhatsApp: números do escritório, quem atende cada um, Orvya IA e modelos. */
export function WhatsAppSettings() {
  const overview = useConnections();
  const [connecting, setConnecting] = useState(false);
  const [editing, setEditing] = useState<{ connection: Connection; fresh: boolean } | null>(null);
  if (overview.isError) return <ErrorCard error={overview.error} onRetry={() => overview.refetch()} />;
  if (!overview.data) return <Skeleton count={4} height={64} />;
  const { limit, used, signup, items } = overview.data;
  const full = used >= limit;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="m-0 text-sm text-muted-foreground">
          {limit === 0
            ? 'O plano atual não inclui números de WhatsApp.'
            : `${used} de ${limit} ${limit === 1 ? 'número em uso' : 'números em uso'}`}
        </p>
        {/* Reconectar um número que já conta no limite segue possível com o limite cheio: é o botão do próprio número. */}
        <Button
          icon={<Icon name="whatsapp" />}
          disabled={!signup || full}
          onClick={() => setConnecting(true)}
        >
          Conectar WhatsApp
        </Button>
      </div>
      {!signup && (
        <Banner tone="info">A conexão com a Meta ainda não está disponível. Tente mais tarde.</Banner>
      )}
      {full && limit > 0 && (
        <p className="m-0 text-sm text-muted-foreground">
          O limite do plano foi atingido. <Link to="/app/plan">Ver planos</Link>
        </p>
      )}
      {!items.length && (
        <EmptyState
          compact
          title="Nenhum número conectado"
          description="Conecte o WhatsApp Business do escritório para atender os clientes pelo CRM."
        />
      )}
      {items.map((c) => (
        <ConnectionCard
          key={c.id}
          connection={c}
          canReconnect={!!signup}
          onEdit={() => setEditing({ connection: c, fresh: false })}
          onReconnect={() => setConnecting(true)}
        />
      ))}
      {connecting && signup && (
        <ConnectModal
          signup={signup}
          onClose={() => setConnecting(false)}
          onConnected={(connection) => {
            setConnecting(false);
            setEditing({ connection, fresh: true });
          }}
        />
      )}
      {editing && (
        <ConnectionModal
          connection={editing.connection}
          fresh={editing.fresh}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function ConnectModal({
  signup,
  onClose,
  onConnected,
}: {
  signup: NonNullable<ConnectionsOverview['signup']>;
  onClose: () => void;
  onConnected: (connection: Connection) => void;
}) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<'phone' | 'orvya'>('phone');
  // Carrega antes do clique: a janela da Meta tem de abrir na hora, ou o navegador a bloqueia.
  const sdk = useQuery({
    queryKey: ['whatsapp', 'sdk', signup.appId],
    queryFn: () => loadSdk(signup),
    staleTime: Infinity,
    retry: false,
  });
  // Enquanto a janela da Meta está aberta, dá para desistir; depois dela, o Orvya está gravando o número.
  const [waiting, setWaiting] = useState<AbortController | null>(null);
  const connect = useMutation({
    mutationFn: async () => {
      const abort = new AbortController();
      setWaiting(abort);
      const result = await openSignup(sdk.data!, signup, mode === 'phone', abort.signal).finally(() =>
        setWaiting(null),
      );
      return result && !abort.signal.aborted
        ? api.post<Connection>('/whatsapp/connections', result)
        : null;
    },
    onSuccess: (connection) => {
      if (!connection) return;
      void qc.invalidateQueries({ queryKey: keys.connections });
      void qc.invalidateQueries({ queryKey: keys.summary });
      onConnected(connection);
    },
  });
  const saving = connect.isPending && !waiting;
  const close = () => {
    waiting?.abort();
    onClose();
  };
  return (
    <Modal
      open
      size="medium"
      onClose={close}
      dismissible={!saving}
      title="Conectar WhatsApp"
      footer={
        <ModalActions
          onCancel={close}
          cancelDisabled={saving}
          confirmLabel="Continuar na Meta"
          loading={connect.isPending}
          disabled={!sdk.data}
          onConfirm={() => connect.mutate()}
        />
      }
    >
      <FormStack>
        <RadioGroup<'phone' | 'orvya'>
          variant="cards"
          ariaLabel="Como usar o número"
          value={mode}
          onChange={setMode}
          disabled={connect.isPending}
          options={[
            {
              value: 'phone',
              label: 'Continuar usando no celular (recomendado)',
              description:
                'O mesmo número funciona no aplicativo WhatsApp Business e no Orvya. Traz contatos e até 6 meses de conversas.',
            },
            {
              value: 'orvya',
              label: 'Usar só no Orvya',
              description: 'Para um número novo ou que não esteja em nenhum aplicativo do WhatsApp.',
            },
          ]}
        />
        <Banner tone="info" title="O que esperar da janela da Meta">
          <ul className="m-0 pl-4">
            <li>Entre com o Facebook de quem administra a empresa.</li>
            <li>A Meta mostra o nome ODSign, nosso aplicativo.</li>
            {mode === 'phone' && (
              <li>
                No celular, abra o WhatsApp Business atualizado e leia o código. Aceite compartilhar o
                histórico para trazer as conversas.
              </li>
            )}
            <li>
              A Meta cobra do escritório os modelos e as respostas acima do limite grátis do mês. O que sai
              pelo celular não é cobrado.
            </li>
          </ul>
        </Banner>
        {sdk.isError && (
          <Banner
            tone="warning"
            title="A janela da Meta não carregou."
            action={
              <Button size="sm" variant="outline" onClick={() => void sdk.refetch()}>
                Tentar de novo
              </Button>
            }
          >
            Um bloqueador de anúncios pode estar impedindo. Libere o Orvya e tente de novo.
          </Banner>
        )}
        {waiting && (
          <Banner tone="gray" title="Continue na janela da Meta.">
            Se ela não abriu, libere as janelas pop-up do Orvya no navegador, cancele e tente de novo.
          </Banner>
        )}
        {connect.isError && (
          <Banner tone="danger" title="Não foi possível conectar.">
            {connect.error instanceof ApiError
              ? errorMessage(connect.error)
              : 'A Meta não concluiu a conexão. Tente de novo.'}
          </Banner>
        )}
        {connect.isSuccess && !connect.data && (
          <Banner tone="gray">A janela foi fechada antes do fim. Nada foi conectado.</Banner>
        )}
      </FormStack>
    </Modal>
  );
}

function ConnectionCard({
  connection: c,
  canReconnect,
  onEdit,
  onReconnect,
}: {
  connection: Connection;
  canReconnect: boolean;
  onEdit: () => void;
  onReconnect: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [pin, setPin] = useState(false);
  const [templates, setTemplates] = useState(false);
  const live = c.status !== 'DISCONNECTED';
  const disconnect = useMutation({
    mutationFn: () => api.del(`/whatsapp/connections/${c.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.all });
      toast.success('Número desconectado.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const people =
    c.accessMode === 'ALL'
      ? 'Todo o escritório'
      : [
          c.userIds.length && `${c.userIds.length} ${c.userIds.length === 1 ? 'pessoa' : 'pessoas'}`,
          c.teamIds.length && `${c.teamIds.length} ${c.teamIds.length === 1 ? 'equipe' : 'equipes'}`,
        ]
          .filter(Boolean)
          .join(' e ') || 'Só administradores';
  return (
    <Card>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="m-0 truncate text-base font-semibold">{c.name}</h3>
            <p className="m-0 text-sm text-muted-foreground">
              {[c.displayPhone, c.verifiedName !== c.name && c.verifiedName].filter(Boolean).join(' · ')}
            </p>
          </div>
          <Badge tone={c.suspended ? 'warning' : STATUS[c.status].tone}>
            {c.suspended ? 'Suspenso pelo plano' : STATUS[c.status].label}
          </Badge>
          {live && (
            <>
              <Button size="sm" variant="outline" onClick={onEdit}>
                Configurar
              </Button>
              <Dropdown
                align="end"
                trigger={(p) => (
                  <IconButton {...p} label={`Opções de ${c.name}`} variant="ghost" size="icon-sm">
                    <Icon name="ellipsis-v" />
                  </IconButton>
                )}
                items={[
                  {
                    label: 'Ver conversas',
                    icon: <Icon name="comments" />,
                    onClick: () => navigate(`/app/crm/conversas?numero=${c.id}`),
                  },
                  { label: 'Modelos', icon: <Icon name="file-alt" />, onClick: () => setTemplates(true) },
                  {
                    label: 'Desconectar',
                    icon: <Icon name="plug" />,
                    danger: true,
                    disabled: disconnect.isPending,
                    onClick: async () => {
                      if (
                        await confirm({
                          title: `Desconectar ${c.name}?`,
                          message:
                            c.mode === 'COEXISTENCE'
                              ? 'O Orvya para de receber e enviar por este número. As conversas ficam guardadas, e o aplicativo do celular segue funcionando.'
                              : 'O Orvya para de receber e enviar por este número. As conversas ficam guardadas.',
                          confirmLabel: 'Desconectar',
                          danger: true,
                        })
                      )
                        disconnect.mutate();
                    },
                  },
                ]}
              />
            </>
          )}
        </div>
        {c.status === 'RECONNECT_REQUIRED' && (
          <Banner
            tone="danger"
            title="Este número parou de receber mensagens no Orvya."
            action={
              <Button size="sm" disabled={!canReconnect} onClick={onReconnect}>
                Conectar de novo
              </Button>
            }
          >
            {c.statusReason ?? 'A autorização da Meta venceu ou foi retirada.'}
          </Banner>
        )}
        {c.suspended && live && (
          <Banner tone="warning">
            O plano atual não cobre este número: ele recebe mensagens, mas não envia. Desconecte outro número
            ou mude de plano.
          </Banner>
        )}
        {c.needsPin && (
          <Banner
            tone="warning"
            title="Falta o PIN deste número."
            action={
              <Button size="sm" onClick={() => setPin(true)}>
                Informar PIN
              </Button>
            }
          >
            É o código de 6 números da confirmação em duas etapas do WhatsApp.
          </Banner>
        )}
        {c.paymentIssue && live && (
          <Banner
            tone="warning"
            title="A Meta recusou envios por falta de pagamento."
            action={
              c.paymentUrl ? (
                <Button size="sm" onClick={() => window.open(c.paymentUrl!, '_blank', 'noopener')}>
                  Abrir na Meta
                </Button>
              ) : undefined
            }
          >
            Cadastre o cartão do escritório na conta da Meta.
          </Banner>
        )}
        {live && isImporting(c) && (
          <ProgressBar
            value={c.historyProgress ?? 0}
            label="Importando as conversas do celular"
            showLabel
            showValue
          />
        )}
        {live && c.historySync === 'DECLINED' && (
          <p className="m-0 text-sm text-muted-foreground">
            O histórico não foi compartilhado no celular: as conversas começam da data da conexão.
          </p>
        )}
        {live && c.historySync === 'FAILED' && (
          <p className="m-0 text-sm text-muted-foreground">
            A Meta não entregou o histórico. As mensagens novas chegam normalmente.
          </p>
        )}
        {live && (
          <DescriptionList
            items={[
              ['Uso', c.mode === 'COEXISTENCE' ? 'No celular e no Orvya' : 'Só no Orvya'],
              ['Quem atende', people],
              [
                'Orvya IA',
                `${AI_LABEL[c.aiMode]}${c.aiMode === 'AUTO' && c.aiAssistantName ? `, com ${c.aiAssistantName}` : ''}`,
              ],
              ['Qualidade na Meta', QUALITY[c.qualityRating ?? ''] ?? 'Sem avaliação ainda'],
              ['Último sinal', c.lastEventAt ? dateTime(c.lastEventAt) : 'Nenhum ainda'],
            ]}
          />
        )}
      </div>
      {pin && <PinModal connection={c} onClose={() => setPin(false)} />}
      {templates && <TemplatesModal connection={c} onClose={() => setTemplates(false)} />}
    </Card>
  );
}

function PinModal({ connection, onClose }: { connection: Connection; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api.post(`/whatsapp/connections/${connection.id}/register`, { pin }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.connections });
      void qc.invalidateQueries({ queryKey: keys.summary });
      toast.success('Número pronto para enviar.');
      onClose();
    },
    onError: (e) => setError((e instanceof ApiError && e.fieldErrors.pin) || errorMessage(e)),
  });
  return (
    <Modal
      open
      size="narrow"
      onClose={onClose}
      title="PIN do WhatsApp"
      footer={
        <ModalActions
          onCancel={onClose}
          cancelDisabled={save.isPending}
          confirmLabel="Confirmar"
          loading={save.isPending}
          disabled={pin.length !== 6}
          onConfirm={() => save.mutate()}
        />
      }
    >
      <Field
        label="PIN de 6 números"
        required
        htmlFor="wa-pin"
        error={error}
        hint="Se ninguém lembra, redefina no Gerenciador do WhatsApp, na conta da Meta."
      >
        <TextInput
          id="wa-pin"
          value={pin}
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          invalid={!!error}
          onChange={(e) => {
            setPin(e.target.value.replace(/\D/g, ''));
            setError(null);
          }}
        />
      </Field>
    </Modal>
  );
}

function TemplatesModal({ connection, onClose }: { connection: Connection; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const templates = useMetaTemplates(connection.id);
  const [creating, setCreating] = useState(false);
  const refresh = useMutation({
    mutationFn: () => api.get(`/whatsapp/connections/${connection.id}/templates`, { refresh: 1 }),
    onSuccess: (data) => qc.setQueryData(keys.templates(connection.id), data),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/whatsapp/connections/${connection.id}/templates/${id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.templates(connection.id) });
      toast.success('Modelo excluído.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (creating) return <NewTemplateModal connectionId={connection.id} onClose={() => setCreating(false)} />;
  return (
    <Modal
      open
      size="wide"
      onClose={onClose}
      title="Modelos"
      description="Textos aprovados pela Meta para começar uma conversa ou retomar depois de 24 horas."
      headerActions={
        <Button size="sm" variant="outline" loading={refresh.isPending} onClick={() => refresh.mutate()}>
          Atualizar
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <Button className="self-start" icon={<Icon name="plus" />} onClick={() => setCreating(true)}>
          Criar modelo
        </Button>
        {templates.isError && <ErrorCard error={templates.error} onRetry={() => templates.refetch()} />}
        {templates.isLoading && <Skeleton count={3} height={56} />}
        {templates.data && !templates.data.items.length && (
          <EmptyState
            compact
            title="Nenhum modelo"
            description="Crie o primeiro, como um lembrete de reunião."
          />
        )}
        <ul className="m-0 flex list-none flex-col p-0">
          {templates.data?.items.map((t) => (
            <li key={t.id} className="flex items-start gap-3 border-b border-border py-3 last:border-b-0">
              <div className="min-w-0 flex-1">
                <p className="m-0 flex flex-wrap items-center gap-2 text-sm font-medium">
                  {t.title} <TemplateBadge status={t.status} />
                  <span className="font-normal text-muted-foreground">
                    {CATEGORY_LABEL[t.category] ?? 'Outro'}
                  </span>
                </p>
                <p className="m-0 text-sm [overflow-wrap:anywhere] whitespace-pre-wrap text-muted-foreground">
                  {t.body}
                </p>
                {t.status === 'APPROVED' && !t.sendable && (
                  <p className="m-0 text-xs text-muted-foreground">
                    Usa recursos que o Orvya ainda não envia, como imagem no topo.
                  </p>
                )}
              </div>
              <IconButton
                label={`Excluir ${t.title}`}
                variant="ghost"
                size="icon-sm"
                disabled={remove.isPending}
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'Excluir modelo',
                      message: `Excluir “${t.title}” também na Meta? Outros sistemas que usam este modelo deixam de enviá-lo.`,
                      confirmLabel: 'Excluir',
                      danger: true,
                    })
                  )
                    remove.mutate(t.id);
                }}
              >
                <Icon name="trash-alt" />
              </IconButton>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}

/** Quem atende o número e o papel do Orvya IA nele. Abre sozinho logo depois de conectar. */
function ConnectionModal({
  connection: c,
  fresh,
  onClose,
}: {
  connection: Connection;
  fresh: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const perms = usePerms();
  const { members, name: memberName, isSuccess: membersReady } = useMembers();
  const { teams, isSuccess: teamsReady } = useTeams();
  const assistants = useQuery({
    queryKey: ASSISTANTS_KEY,
    queryFn: ({ signal }) => knowledgeApi.assistants(signal),
    enabled: perms.can('admin.access'),
    retry: false,
  });
  const [name, setName] = useState(c.name);
  const [accessMode, setAccessMode] = useState(c.accessMode);
  const [users, setUsers] = useState<AcOption[]>(() => c.userIds.map((id) => ({ id, label: '…' })));
  const [groups, setGroups] = useState<AcOption[]>(() => c.teamIds.map((id) => ({ id, label: '…' })));
  const [aiMode, setAiMode] = useState<AiMode>(c.aiMode);
  const [assistant, setAssistant] = useState(c.aiAssistantId ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Os nomes chegam depois dos ids.
  useEffect(() => {
    if (membersReady) setUsers((list) => list.map((u) => ({ ...u, label: memberName(u.id) })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [membersReady]);
  useEffect(() => {
    if (teamsReady)
      setGroups((list) =>
        list.map((g) => ({ ...g, label: teams.find((t) => t.id === g.id)?.name ?? 'Equipe' })),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamsReady]);

  const find = (options: AcOption[]) => async (q: string) =>
    options.filter((o) => fold(o.label).includes(fold(q)));
  const save = useMutation({
    mutationFn: () =>
      api.patch<Connection>(`/whatsapp/connections/${c.id}`, {
        name: name.trim(),
        accessMode,
        userIds: accessMode === 'SELECTED' ? users.map((u) => u.id) : [],
        teamIds: accessMode === 'SELECTED' ? groups.map((g) => g.id) : [],
        aiMode,
        aiAssistantId: assistant || null,
      }),
    onSuccess: () => {
      for (const queryKey of [keys.connections, keys.summary, keys.lists])
        void qc.invalidateQueries({ queryKey });
      toast.success('Configurações salvas.');
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) setErrors(e.fieldErrors);
      toast.error(errorMessage(e));
    },
  });
  const submit = () => {
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Obrigatório';
    if (aiMode === 'AUTO' && !assistant) next.aiAssistantId = 'Escolha o assistente';
    setErrors(next);
    if (!Object.keys(next).length) save.mutate();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={fresh ? 'WhatsApp conectado' : c.name}
      description={
        fresh
          ? 'Falta só dizer quem atende este número e como o Orvya IA ajuda. Dá para mudar depois.'
          : undefined
      }
      footer={
        <ModalActions
          onCancel={onClose}
          cancelLabel={fresh ? 'Agora não' : undefined}
          cancelDisabled={save.isPending}
          confirmLabel="Salvar"
          loading={save.isPending}
          onConfirm={submit}
        />
      }
    >
      <FormStack>
        {fresh && isImporting(c) && (
          <Banner tone="progress" title="Importando as conversas do celular">
            Pode levar algumas horas. Mantenha o WhatsApp Business aberto no celular por alguns minutos.
          </Banner>
        )}
        <Field label="Nome no Orvya" required htmlFor="wc-name" error={errors.name}>
          <TextInput
            id="wc-name"
            value={name}
            maxLength={60}
            invalid={!!errors.name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Quem atende" error={errors.userIds}>
          <RadioGroup<'ALL' | 'SELECTED'>
            vertical
            value={accessMode}
            onChange={setAccessMode}
            options={[
              { value: 'ALL', label: 'Todo o escritório' },
              { value: 'SELECTED', label: 'Só as pessoas e equipes escolhidas' },
            ]}
          />
        </Field>
        {accessMode === 'SELECTED' && (
          <>
            <Field label="Pessoas">
              <MultiAutocomplete
                aria-label="Pessoas que atendem"
                values={users}
                onChange={setUsers}
                load={find(
                  members
                    .filter((m) => m.status === 'ACTIVE')
                    .map((m) => ({ id: m.userId, label: m.name, sublabel: m.email })),
                )}
                placeholder="Digite para procurar"
              />
            </Field>
            {(teams.length > 0 || groups.length > 0) && (
              <Field label="Equipes">
                <MultiAutocomplete
                  aria-label="Equipes que atendem"
                  values={groups}
                  onChange={setGroups}
                  load={find(teams.map((t) => ({ id: t.id, label: t.name })))}
                  placeholder="Digite para procurar"
                />
              </Field>
            )}
            <p className="m-0 text-sm text-muted-foreground">
              Administradores sempre veem as conversas de todos os números.
            </p>
          </>
        )}
        <Field label="Orvya IA neste número">
          <RadioGroup<AiMode>
            variant="cards"
            value={aiMode}
            onChange={setAiMode}
            options={[
              { value: 'OFF', label: 'Desligado', description: 'Só a equipe escreve.' },
              {
                value: 'SUGGEST',
                label: 'Sugerir',
                description: 'Escreve um rascunho quando a pessoa pede. Quem envia é ela.',
              },
              {
                value: 'AUTO',
                label: 'Responder sozinho',
                description:
                  'Responde com a base de conhecimento e passa para a equipe quando não souber ou o cliente pedir.',
              },
            ]}
          />
        </Field>
        {aiMode !== 'OFF' && (
          <Field
            label="Assistente"
            required={aiMode === 'AUTO'}
            htmlFor="wc-assistant"
            error={errors.aiAssistantId}
          >
            <Select
              id="wc-assistant"
              value={assistant}
              invalid={!!errors.aiAssistantId}
              placeholder={aiMode === 'AUTO' ? 'Escolha' : 'Nenhum: só o texto da conversa'}
              onChange={(e) => setAssistant(e.target.value)}
              options={(assistants.data?.items ?? [])
                .filter((a) => a.enabled || a.id === assistant)
                .map((a) => ({ value: a.id, label: a.name }))}
            />
          </Field>
        )}
        {aiMode === 'AUTO' && (
          <Banner tone="warning" title="O cliente recebe o que está na base deste assistente">
            Use um assistente só com o que pode ser dito a qualquer pessoa: endereço, horário, documentos e
            serviços. Ele não vê processos nem dados de clientes. Cada resposta usa créditos do Orvya IA.
          </Banner>
        )}
      </FormStack>
    </Modal>
  );
}
