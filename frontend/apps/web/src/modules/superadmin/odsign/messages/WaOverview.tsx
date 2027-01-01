import { useState } from 'react';
import {
  Badge,
  Banner,
  Button,
  Card,
  COLUMN_WIDTH,
  EmptyState,
  Field,
  FormModal,
  Table,
  TextInput,
  type Column,
} from '@orvya/ui';
import { date, dateTime, relative } from '@/lib/format';
import { useOds } from '../client';
import { OdsBadge, useOdsConfirm } from '../ui';
import { Note, RunButton, SetupSteps, useMessageAction } from './shared';
import {
  NUMBER_STATUS,
  QUALITY,
  tierLabel,
  type WaConnectionData,
  type WaNumber,
  type WaPageProps,
  type WaTab,
} from './types';

const VERIFICATION: Record<string, string> = {
  VERIFIED: 'Verificada',
  NOT_VERIFIED: 'Não verificada',
  PENDING: 'Em análise',
  PENDING_SUBMISSION: 'Envio pendente',
  REJECTED: 'Recusada',
  FAILED: 'Falhou',
  EXPIRED: 'Expirada',
  REVOKED: 'Revogada',
};
const REVIEW: Record<string, string> = {
  APPROVED: 'Aprovada',
  PENDING: 'Em análise',
  REJECTED: 'Recusada',
  DEFERRED: 'Adiada',
};
const HEALTH: Record<string, { label: string; tone: string }> = {
  AVAILABLE: { label: 'Pode enviar', tone: 'success' },
  LIMITED: { label: 'Limitada', tone: 'warning' },
  BLOCKED: { label: 'Bloqueada', tone: 'danger' },
};
const NOT_CONNECTED = 'Conecte a conta da Meta (passo 1) antes.';

const numberName = (n: WaNumber | null | undefined) => n?.display_phone_number || n?.id || '';
const limitOf = (n: WaNumber) =>
  tierLabel(n.whatsapp_business_manager_messaging_limit ?? n.messaging_limit_tier);
/** O que a Meta diz do número quando limita o envio (ex.: o nome de exibição ainda em análise). */
const numberNotes = (n: WaNumber) =>
  (n.health_status?.entities ?? [])
    .filter((e) => e.entity_type === 'PHONE_NUMBER')
    .flatMap((e) => e.additional_info ?? []);

function tokenInfo(c: WaConnectionData) {
  const t = c.snapshot.token;
  if (!t) return c.app_ready ? 'não verificado' : 'informe o ID e o segredo do app para verificar';
  if (t.error) return 'não foi possível verificar';
  if (!t.valid) return 'inválido ou revogado';
  if (t.expires_at === 0) return 'permanente';
  return t.expires_at ? `expira em ${date(new Date(t.expires_at * 1000).toISOString())}` : 'válido';
}

/** Os textos soltos dentro de um aviso da Meta, sem a estrutura técnica. */
const texts = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.flatMap(texts)
    : value && typeof value === 'object'
      ? Object.values(value).flatMap(texts)
      : value === null || value === undefined || value === ''
        ? []
        : [String(value)];
/** Restrição, violação, desativação ou bloqueio avisados pela Meta. */
function accountAlert(c: WaConnectionData) {
  const e = c.snapshot.events?.account_update;
  const kind = String(e?.value.event ?? '');
  const label = /VIOLATION/i.test(kind)
    ? 'Violação das regras da Meta'
    : /RESTRICTION/i.test(kind)
      ? 'Conta com restrição'
      : /DISABLED/i.test(kind)
        ? 'Conta desativada'
        : /BAN/i.test(kind)
          ? 'Conta bloqueada'
          : null;
  if (!e || !label) return null;
  return {
    at: e.at,
    label,
    detail: texts(e.value.restriction_info ?? e.value.violation_info ?? e.value.ban_info).join(' · '),
  };
}

/** Visão geral do WhatsApp: primeiros passos, números conectados e a conta na Meta. */
export function WaOverview({
  connection: c,
  templates,
  actions,
  recommended,
  onTab,
  onRecommended,
}: Pick<WaPageProps, 'connection' | 'templates' | 'actions' | 'recommended'> & {
  onTab: (tab: WaTab) => void;
  onRecommended: () => void;
}) {
  const { canWrite } = useOds();
  const { run, pending } = useMessageAction();
  const ask = useOdsConfirm();
  const [registering, setRegistering] = useState<WaNumber | null>(null);
  const snap = c.snapshot;
  const numbers = snap.numbers ?? [];
  const sender = numbers.find((n) => n.id === c.phone_number_id) ?? null;
  const verification = (snap.waba?.business_verification_status ?? '').toUpperCase();
  const verificationLabel = VERIFICATION[verification] ?? 'Situação desconhecida';
  const alert = accountAlert(c);
  const use = async (n: WaNumber) => {
    if (
      await ask({
        title: `Enviar pelo número ${numberName(n)}?`,
        body: [
          `Códigos de confirmação, convites, lembretes e avisos dos envelopes de todas as contas passam a sair de ${numberName(n)}${sender ? `, no lugar de ${numberName(sender)}` : ''}. Quem já recebia do número atual vê as novas mensagens numa conversa separada no WhatsApp.`,
          'Os modelos aprovados valem para os números da mesma conta WhatsApp Business. Para voltar, use Usar este no número de antes.',
        ],
        confirm: 'Enviar por este número',
      })
    )
      await run('POST', `/whatsapp/numeros/${encodeURIComponent(n.id)}/usar`);
  };
  const columns: Column<WaNumber>[] = [
    {
      key: 'number',
      header: 'Número',
      width: COLUMN_WIDTH.primary,
      render: (n) => (
        <div>
          <span className="font-medium">{numberName(n)}</span>
          <Note>
            {[
              n.verified_name || 'Sem nome',
              n.account_mode === 'SANDBOX' && 'teste',
              n.is_official_business_account && 'conta oficial',
            ]
              .filter(Boolean)
              .join(' · ')}
          </Note>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      render: (n) => {
        const s = NUMBER_STATUS[n.status ?? ''];
        const notes = numberNotes(n);
        return (
          <div title={notes.join(' ') || undefined}>
            <OdsBadge tone={s?.tone ?? 'neutral'}>{s?.label ?? 'Sem informação'}</OdsBadge>
            {n.health_status?.can_send_message === 'LIMITED' && (
              <Note tone="warning">
                Envio limitado pela Meta
                {notes.some((x) => /display name/i.test(x)) && ' (nome de exibição em análise)'}
              </Note>
            )}
          </div>
        );
      },
    },
    {
      key: 'quality',
      header: 'Qualidade',
      hideBelow: 'lg',
      render: (n) => {
        const q = QUALITY[n.quality_rating ?? 'UNKNOWN'] ?? QUALITY.UNKNOWN;
        return <OdsBadge tone={q.tone}>{q.label}</OdsBadge>;
      },
    },
    {
      key: 'limit',
      header: 'Limite de envio',
      hideBelow: 'lg',
      render: (n) => (
        <div>
          {limitOf(n)}
          {n.throughput?.level && (
            <Note>
              {n.throughput.level === 'HIGH'
                ? 'até 1.000 mensagens por segundo'
                : 'até 80 mensagens por segundo'}
            </Note>
          )}
        </div>
      ),
    },
    {
      key: 'use',
      header: 'Uso',
      align: 'right',
      render: (n) =>
        n.id === c.phone_number_id ? (
          <Badge tone="primary">Envia as mensagens</Badge>
        ) : !canWrite ? null : n.status && n.status !== 'CONNECTED' && n.platform_type !== 'CLOUD_API' ? (
          <Button size="sm" variant="outline" onClick={() => setRegistering(n)}>
            Registrar
          </Button>
        ) : (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => void use(n)}>
            Usar este
          </Button>
        ),
    },
  ];
  return (
    <div className="flex flex-col gap-5">
      {snap.error && (
        <Banner
          tone="danger"
          title="A Meta não respondeu como esperado"
          action={<RunButton path="/whatsapp/sincronizar">Tentar de novo</RunButton>}
        >
          {snap.error}
        </Banner>
      )}
      {verification && verification !== 'VERIFIED' && (
        <Banner tone="warning" title={`Verificação da empresa na Meta: ${verificationLabel.toLowerCase()}`}>
          Enquanto a verificação não é concluída, o limite fica em{' '}
          {tierLabel(snap.waba?.whatsapp_business_manager_messaging_limit)} e a Meta não deixa criar modelos
          de Autenticação (os códigos de confirmação do celular, de senha e de quem assina). Conclua em
          Gerenciador de Negócios › Central de segurança; depois, crie o modelo de código em Modelos › Criar
          recomendados.
        </Banner>
      )}
      {alert && (
        <Banner tone="warning" title="Aviso da Meta sobre a conta">
          {alert.label} · {relative(alert.at)}
          {alert.detail && <span className="block text-xs">{alert.detail}</span>}
        </Banner>
      )}
      <SetupSteps
        steps={[
          {
            title: 'Conectar a conta da Meta',
            text: 'Token permanente de usuário do sistema, ID da conta WhatsApp Business e o número que envia.',
            done: c.configured && c.last_test_ok === true,
            action: (
              <Button size="sm" variant="outline" onClick={() => onTab('conexao')}>
                Abrir a conexão
              </Button>
            ),
          },
          {
            title: 'Receber os eventos (webhook)',
            text: 'Entrega, leitura, falhas e aprovação dos modelos chegam na hora.',
            done: !!c.webhook.last_event_at,
            action: (
              <RunButton path="/whatsapp/webhook" reason={c.configured ? null : NOT_CONNECTED}>
                Configurar webhook
              </RunButton>
            ),
          },
          {
            title: 'Criar os modelos de mensagem',
            text: 'Use os modelos recomendados (código, convite, lembrete, expiração e conclusão) ou crie os seus.',
            done: recommended.every((r) => r.exists) || templates.some((t) => t.status === 'APPROVED'),
            action: canWrite && (
              <Button
                size="sm"
                variant="outline"
                disabled={!c.configured}
                title={c.configured ? undefined : NOT_CONNECTED}
                onClick={onRecommended}
              >
                Criar modelos recomendados
              </Button>
            ),
          },
          {
            title: 'Escolher o modelo de cada ação',
            text: 'Cada ação usa um modelo aprovado: códigos, convites, lembretes e recuperação de senha.',
            done: actions.some((a) => a.ready),
            action: (
              <Button size="sm" variant="outline" onClick={() => onTab('actions')}>
                Ver mensagens
              </Button>
            ),
          },
        ]}
      />
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <Card
          title="Números conectados"
          wrapperClassName="xl:col-span-2"
          flush
          meta={
            snap.fetched_at && (
              <span title={dateTime(snap.fetched_at)}>
                Atualizado {relative(snap.fetched_at)}
                {snap.stale && ' · há mudanças na Meta'}
              </span>
            )
          }
        >
          <Table
            caption="Números conectados"
            columns={columns}
            rows={numbers}
            rowKey={(n) => n.id}
            getRowLabel={numberName}
            empty={
              <EmptyState
                compact
                title="Nenhum número"
                description={
                  c.configured
                    ? 'Use Sincronizar, no alto da página, para ler os números.'
                    : 'Conecte a conta da Meta para ver os números.'
                }
              />
            }
          />
          {c.configured && !sender && numbers.length > 0 && (
            <div className="px-5 pt-3">
              <Note tone="danger">
                O ID do número configurado não está nesta conta: escolha um número acima.
              </Note>
            </div>
          )}
        </Card>
        <Card
          title="Conta WhatsApp Business"
          rows={
            snap.waba
              ? [
                  ['Nome', snap.waba.name],
                  ['ID', snap.waba.id],
                  ...(verification
                    ? [['Verificação da empresa', verificationLabel] as [string, string]]
                    : []),
                  ...(snap.waba.account_review_status
                    ? [
                        [
                          'Revisão da conta',
                          REVIEW[snap.waba.account_review_status] ?? 'Situação desconhecida',
                        ] as [string, string],
                      ]
                    : []),
                  ...(HEALTH[snap.waba.health_status?.can_send_message ?? '']
                    ? [
                        [
                          'Saúde',
                          <OdsBadge
                            key="health"
                            tone={HEALTH[snap.waba.health_status!.can_send_message!].tone}
                          >
                            {HEALTH[snap.waba.health_status!.can_send_message!].label}
                          </OdsBadge>,
                        ] as [string, React.ReactNode],
                      ]
                    : []),
                  ...(snap.waba.whatsapp_business_manager_messaging_limit
                    ? [
                        [
                          'Limite do portfólio',
                          tierLabel(snap.waba.whatsapp_business_manager_messaging_limit),
                        ] as [string, string],
                      ]
                    : []),
                  ...(snap.waba.currency ? [['Moeda', snap.waba.currency] as [string, string]] : []),
                  ['Token', tokenInfo(c)],
                  ['Versão da Graph API', c.api_version],
                ]
              : undefined
          }
          footer={
            <Button size="sm" variant="ghost" onClick={() => onTab('conexao')}>
              Credenciais, teste e webhook
            </Button>
          }
        >
          {!snap.waba && (
            <p className="m-0 text-sm text-muted-foreground">
              {c.configured ? 'Use Sincronizar para ler a conta.' : 'Sem conexão.'}
            </p>
          )}
        </Card>
      </div>
      {registering && <RegisterModal number={registering} onClose={() => setRegistering(null)} />}
    </div>
  );
}

function RegisterModal({ number, onClose }: { number: WaNumber; onClose: () => void }) {
  const { run, pending, errors } = useMessageAction();
  const [pin, setPin] = useState('');
  return (
    <FormModal
      open
      size="narrow"
      title={`Registrar ${numberName(number)}`}
      confirmLabel="Registrar"
      loading={pending}
      disabled={pin.length !== 6}
      onClose={onClose}
      onConfirm={() =>
        void run('POST', `/whatsapp/numeros/${encodeURIComponent(number.id)}/registrar`, { pin }).then(
          (ok) => ok && onClose(),
        )
      }
    >
      <p className="m-0 text-sm text-muted-foreground">
        Registra o número na Cloud API. Informe o PIN de 6 dígitos da confirmação em duas etapas do número; se
        ele ainda não tiver um, este será o PIN dele. A Meta aceita até 10 tentativas a cada 72 horas.
      </p>
      <Field label="PIN" required error={errors.pin}>
        <TextInput
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
        />
      </Field>
    </FormModal>
  );
}
