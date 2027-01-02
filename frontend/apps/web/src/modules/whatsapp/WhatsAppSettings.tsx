import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Banner,
  Button,
  Card,
  CircleIconButton,
  EmptyState,
  Field,
  Icon,
  IconButton,
  Modal,
  ModalActions,
  ProgressBar,
  Skeleton,
  TextInput,
  useConfirm,
  useToast,
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { ErrorCard } from '@/components/ErrorCard';
import { api, ApiError, errorMessage } from '@/lib/api';
import { dateTime, plural } from '@/lib/format';
import {
  isImporting,
  keys,
  useConnections,
  useMetaTemplates,
  type AiMode,
  type Connection,
  type MetaTemplate,
} from './api';
import { ConnectionModal } from './ConnectionModal';
import { QrCare, ConnectQrModal } from './ConnectQrModal';
import { ConnectModal, ConnectOptions } from './ConnectWhatsApp';
import { WhatsAppLogo } from './WhatsAppLogo';
import { CATEGORY_LABEL, NewTemplateModal, TemplateBadge } from './TemplateModal';
import { useIaName } from '@/modules/captain/brand';

/**
 * A situação do número, na cor do cartão (31/12/2026, pedido do dono; antes, num selo): verde funcionando, amarelo pedindo
 * atenção e vermelho parado. O verde é o do logotipo. O contorno do cartão é um anel, não uma borda.
 */
const TONE = {
  success: 'bg-success-soft! ring-whatsapp!',
  warning: 'bg-warning-soft! ring-warning!',
  danger: 'bg-destructive-soft! ring-destructive!',
};
function situation(c: Connection): { label: string; tone: keyof typeof TONE } {
  if (c.status === 'DISCONNECTED') return { label: 'Desconectado', tone: 'danger' };
  if (c.status === 'RECONNECT_REQUIRED') return { label: 'Conectar de novo', tone: 'danger' };
  if (c.suspended) return { label: 'Suspenso pelo plano', tone: 'warning' };
  if (c.restriction || c.needsPin || c.paymentIssue)
    return { label: 'Conectado, pede atenção', tone: 'warning' };
  return { label: 'Conectado', tone: 'success' };
}
const AI_LABEL: Record<AiMode, string> = {
  OFF: 'Desligado',
  SUGGEST: 'Sugere respostas',
  AUTO: 'Responde sozinho',
};
/** Qualidade que a Meta dá ao número, pelas reações dos clientes. */
const QUALITY: Record<string, string> = { GREEN: 'Alta', YELLOW: 'Média', RED: 'Baixa' };

/** Parte da página, com título e, à direita, um dado curto. */
function Section({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="m-0 text-base font-semibold">{title}</h3>
        {aside && <span className="text-sm text-muted-foreground">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

/** Configurações › Integrações › WhatsApp: números do escritório, quem atende cada um, Orvya IA e modelos. */
export function WhatsAppSettings() {
  const overview = useConnections();
  const [reconnecting, setReconnecting] = useState<Connection | null>(null);
  const [editing, setEditing] = useState<{ connection: Connection; fresh: boolean } | null>(null);
  // Falha passageira com os números já na tela: eles ficam, com a janela que a pessoa tiver aberto.
  if (overview.isError && !overview.data)
    return <ErrorCard error={overview.error} onRetry={() => overview.refetch()} />;
  if (!overview.data) return <Skeleton count={4} height={64} />;
  const { limit, used, signup, qr, items } = overview.data;
  const connected = (connection: Connection) => {
    setReconnecting(null);
    setEditing({ connection, fresh: true });
  };
  // Sem nenhum número conectado, conectar vem antes dos números antigos; depois, vai para o fim.
  const connect = (
    <Section title={used ? 'Conectar outro número' : 'Escolha como conectar'}>
      <ConnectOptions heading="h4" overview={overview.data} onConnected={connected} />
    </Section>
  );
  return (
    <div className="flex flex-col gap-8">
      {!used && connect}
      {items.length > 0 && (
        <Section
          title={used ? 'Números conectados' : 'Números desconectados'}
          aside={
            used && limit
              ? `${used} de ${limit} ${limit === 1 ? 'número em uso' : 'números em uso'}`
              : undefined
          }
        >
          <div className="grid items-start gap-3 xl:grid-cols-2">
            {items.map((c) => (
              <ConnectionCard
                key={c.id}
                connection={c}
                canReconnect={c.mode === 'QR' ? !!qr : !!signup}
                onEdit={() => setEditing({ connection: c, fresh: false })}
                // Um número que já conta no limite pode ser reconectado mesmo com o limite cheio.
                onReconnect={() => setReconnecting(c)}
              />
            ))}
          </div>
        </Section>
      )}
      {used > 0 && connect}
      {reconnecting?.mode === 'QR' && (
        <ConnectQrModal
          reconnect={reconnecting}
          onClose={() => setReconnecting(null)}
          onConnected={connected}
        />
      )}
      {reconnecting && reconnecting.mode !== 'QR' && signup && (
        <ConnectModal
          mode={reconnecting.mode}
          signup={signup}
          reconnect
          onClose={() => setReconnecting(null)}
          onConnected={connected}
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

/** Número do escritório em um card compacto: o que muda no dia a dia em uma linha, e as ações só em ícones. */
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
  const ia = useIaName();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const [pin, setPin] = useState(false);
  const [templates, setTemplates] = useState(false);
  const [care, setCare] = useState(false);
  const live = c.status !== 'DISCONNECTED';
  const { label: status, tone } = situation(c);
  const qr = c.mode === 'QR';
  const phone = qr || c.mode === 'COEXISTENCE';
  const banned = c.restriction === 'TEMPORARY_BAN' || c.restriction === 'BANNED';
  const disconnect = useMutation({
    mutationFn: () => api.del(`/whatsapp/connections/${c.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.all });
      toast.success('Número desconectado.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const erase = useMutation({
    mutationFn: () => api.del(`/whatsapp/connections/${c.id}/inbox`),
    onSuccess: () => toast.success('Caixa de entrada excluída.'),
    onError: (e) => toast.error(errorMessage(e)),
    // Também na falha: outra pessoa pode ter excluído ou conectado o número antes.
    onSettled: () => qc.invalidateQueries({ queryKey: keys.all }),
  });
  const people =
    c.accessMode === 'ALL'
      ? 'Todo o escritório'
      : [
          c.userIds.length && plural(c.userIds.length, 'pessoa', 'pessoas'),
          c.teamIds.length && plural(c.teamIds.length, 'equipe', 'equipes'),
        ]
          .filter(Boolean)
          .join(' e ') || 'Só administradores';
  const facts = [
    qr ? 'QR Code (não oficial)' : phone ? 'Celular + Orvya' : 'Só no Orvya',
    people,
    `${ia}: ${AI_LABEL[c.aiMode].toLowerCase()}${c.aiMode === 'AUTO' && c.aiAssistantName ? `, com ${c.aiAssistantName}` : ''}`,
    qr
      ? c.groupsEnabled
        ? 'Com grupos'
        : 'Sem grupos'
      : `Qualidade na Meta: ${(QUALITY[c.qualityRating ?? ''] ?? 'Sem avaliação').toLowerCase()}`,
    c.lastEventAt ? `Último sinal: ${dateTime(c.lastEventAt)}` : 'Nenhum sinal ainda',
  ];
  return (
    <Card compact className={TONE[tone]}>
      <div className="flex flex-col gap-2">
        {/* Em tela estreita, as ações descem para a linha de baixo, à direita. */}
        <div className="flex flex-wrap items-center gap-2">
          <WhatsAppLogo mode={c.mode} className={cn('mr-1', !live && 'opacity-50')} />
          <div className="min-w-24 flex-1">
            <h4 className="m-0 truncate text-sm font-semibold">{c.name}</h4>
            <p className="m-0 truncate text-xs text-muted-foreground">
              {[c.displayPhone, c.verifiedName !== c.name && c.verifiedName].filter(Boolean).join(' · ')}
            </p>
          </div>
          {/* O amarelo e o vermelho têm o motivo escrito no cartão; o leitor de tela ouve a situação aqui. */}
          {live && <span className="sr-only">{status}</span>}
          {!live && (
            <CircleIconButton
              label={`Excluir caixa de entrada de ${c.name}`}
              title="Excluir caixa de entrada"
              size="icon-xs"
              className="text-destructive!"
              loading={erase.isPending}
              onClick={async () => {
                if (
                  await confirm({
                    title: `Excluir a caixa de entrada de ${c.name}?`,
                    message: `Todas as conversas de ${c.displayPhone} são apagadas do Orvya para todo o escritório, com as mensagens, os arquivos e as notas internas. Os contatos e os processos continuam${phone ? ', e no celular nada muda' : ''}.`,
                    warning: 'Não dá para desfazer nem recuperar as conversas depois.',
                    typeToConfirm: 'EXCLUIR',
                    confirmLabel: 'Excluir caixa de entrada',
                    danger: true,
                  })
                )
                  erase.mutate();
              }}
            >
              <Icon name="trash-alt" />
            </CircleIconButton>
          )}
          {live && (
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <CircleIconButton
                label={`Configurar ${c.name}`}
                title="Configurar"
                size="icon-xs"
                onClick={onEdit}
              >
                <Icon name="cog" />
              </CircleIconButton>
              {qr ? (
                <CircleIconButton
                  label={`Cuidados com ${c.name}`}
                  title="Cuidados com o número"
                  size="icon-xs"
                  onClick={() => setCare(true)}
                >
                  <Icon name="info-circle" />
                </CircleIconButton>
              ) : (
                <CircleIconButton
                  label={`Modelos de ${c.name}`}
                  title="Modelos"
                  size="icon-xs"
                  className="text-foreground!"
                  onClick={() => setTemplates(true)}
                >
                  <Icon name="whatsapp" />
                </CircleIconButton>
              )}
              <CircleIconButton
                label={`Desconectar ${c.name}`}
                title="Desconectar"
                size="icon-xs"
                className="text-destructive!"
                loading={disconnect.isPending}
                onClick={async () => {
                  if (
                    await confirm({
                      title: `Desconectar ${c.name}?`,
                      message: phone
                        ? 'O Orvya para de receber e enviar por este número. As conversas ficam guardadas, e o aplicativo do celular segue funcionando.'
                        : 'O Orvya para de receber e enviar por este número. As conversas ficam guardadas.',
                      warning: qr
                        ? 'Conectar e desconectar várias vezes aumenta o risco de banimento.'
                        : undefined,
                      confirmLabel: 'Desconectar',
                      danger: true,
                    })
                  )
                    disconnect.mutate();
                }}
              >
                <Icon name="plug" />
              </CircleIconButton>
            </div>
          )}
        </div>
        <p className="m-0 text-xs text-muted-foreground">
          {live ? facts.join(' · ') : `${status} · As conversas continuam guardadas`}
        </p>
        {c.status === 'RECONNECT_REQUIRED' && (
          <Banner
            tone="danger"
            title="Este número parou de receber mensagens no Orvya."
            action={
              banned ? undefined : (
                <Button size="sm" disabled={!canReconnect} onClick={onReconnect}>
                  Conectar de novo
                </Button>
              )
            }
          >
            {c.statusReason ??
              (qr ? 'A conexão foi desfeita no celular.' : 'A autorização da Meta venceu ou foi retirada.')}
            {banned && c.restrictedUntil && ` Prazo: ${dateTime(c.restrictedUntil)}.`}
          </Banner>
        )}
        {c.status === 'ACTIVE' && c.restriction && !banned && (
          <Banner tone="warning" title="O WhatsApp restringiu este número.">
            {c.restriction === 'QUOTA'
              ? 'Ele atingiu o limite de conversas novas do WhatsApp.'
              : 'Ele não pode escrever para quem não respondeu.'}{' '}
            {c.restrictedUntil && `Até ${dateTime(c.restrictedUntil)}, `}
            {c.restrictedUntil ? 'responda' : 'Responda'} só a quem escreveu nas últimas 24 horas. Não
            desconecte nem conecte de novo: isso piora a restrição.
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
            {qr ? 'O celular não entregou todo o histórico.' : 'A Meta não entregou o histórico.'} As
            mensagens novas chegam normalmente.
          </p>
        )}
      </div>
      {pin && <PinModal connection={c} onClose={() => setPin(false)} />}
      {templates && <TemplatesModal connection={c} onClose={() => setTemplates(false)} />}
      {care && (
        <Modal open size="medium" onClose={() => setCare(false)} title="Cuidados com o número">
          <QrCare />
        </Modal>
      )}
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
  const items = templates.data?.items ?? [];
  const reminders = items.filter((t) => t.reminder);
  const count = (...status: MetaTemplate['status'][]) =>
    reminders.filter((t) => status.includes(t.status)).length;
  const refused = count('REJECTED', 'PAUSED', 'DISABLED');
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
          {reminders.length > 0 && (
            <li className="border-b border-border py-3 last:border-b-0">
              <p className="m-0 text-sm font-medium">Lembretes de atividades</p>
              <p className="m-0 text-sm text-muted-foreground">
                Criados pelo Orvya, um para cada combinação de dados. O botão Lembrar pelo WhatsApp, na
                atividade, escolhe e preenche o modelo.
              </p>
              <p className="m-0 text-xs text-muted-foreground">
                {[
                  `${count('APPROVED')} de ${reminders.length} com aprovação da Meta`,
                  count('PENDING') > 0 && `${count('PENDING')} em análise`,
                  refused > 0 && `${refused} sem liberação`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </li>
          )}
          {items
            .filter((t) => !t.reminder)
            .map((t) => (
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
