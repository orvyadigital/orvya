import { Badge, Button, Card, COLUMN_WIDTH, Icon, IconButton, Switch, Table, type Column } from '@orvya/ui';
import { dateTime, money, relative, time } from '@/lib/format';
import { useOds } from '../client';
import { OdsBadge } from '../ui';
import { Note, RunButton, SetupSteps, useMessageAction } from './shared';
import { providerBalance, providerState, type SmsPageProps, type SmsProvider, type SmsTab } from './types';

const SOURCE = { panel: 'credenciais do painel', env: 'credenciais do servidor' };

/** Visão geral do SMS: provedores na ordem de envio, primeiros passos, remoção de acentos e a conta de cada um. */
export function SmsOverview({
  providers,
  actions,
  stripAccents,
  onTab,
  onConfigure,
}: Pick<SmsPageProps, 'providers' | 'actions' | 'stripAccents'> & {
  onTab: (tab: SmsTab) => void;
  onConfigure: (provider: string) => void;
}) {
  const { canWrite } = useOds();
  const { run, pending } = useMessageAction();
  const several = providers.length > 1;
  const main = providers.find((p) => p.key === 'smsmais') ?? providers[0];
  const connected = providers.filter((p) => p.has_key);
  const order = providers.map((p) => p.key);
  const disabled = providers.filter((p) => !p.enabled).map((p) => p.key);
  const save = (nextOrder: string[], nextDisabled: string[]) =>
    void run('PUT', '/sms/provedores', { order: nextOrder, disabled: nextDisabled });
  const move = (i: number, delta: number) => {
    const next = [...order];
    [next[i], next[i + delta]] = [next[i + delta], next[i]];
    save(next, disabled);
  };
  const columns: Column<SmsProvider>[] = [
    ...(several
      ? [
          {
            key: 'order',
            header: 'Ordem',
            width: COLUMN_WIDTH.dateTime,
            render: (p: SmsProvider) => {
              const i = order.indexOf(p.key);
              return (
                <span className="flex items-center gap-1">
                  <span className="w-5 text-center font-semibold">{p.position}</span>
                  {canWrite && (
                    <>
                      <IconButton
                        label={`Subir ${p.label} na ordem`}
                        disabled={i === 0 || pending}
                        onClick={() => move(i, -1)}
                      >
                        <Icon name="arrow-up" />
                      </IconButton>
                      <IconButton
                        label={`Descer ${p.label} na ordem`}
                        disabled={i === providers.length - 1 || pending}
                        onClick={() => move(i, 1)}
                      >
                        <Icon name="arrow-down" />
                      </IconButton>
                    </>
                  )}
                </span>
              );
            },
          },
        ]
      : []),
    {
      key: 'provider',
      header: 'Provedor',
      width: COLUMN_WIDTH.primary,
      render: (p) => (
        <div>
          <span className="flex flex-wrap items-center gap-2 font-medium">
            {p.label}
            {several && (
              <Badge tone={p.position === 1 ? 'primary' : 'neutral'}>
                {p.position === 1 ? 'Principal' : 'Reserva'}
              </Badge>
            )}
            {p.sandbox && <Badge tone="warning">Homologação</Badge>}
          </span>
          <Note>
            {p.source ? SOURCE[p.source] : 'sem credenciais'}
            {p.max_chars ? ` · até ${p.max_chars} caracteres` : ''}
          </Note>
          <Note>
            Saldo {providerBalance(p)}
            {typeof p.snapshot.sms === 'number' &&
              ` (cerca de ${p.snapshot.sms.toLocaleString('pt-BR')} SMS)`}{' '}
            · {p.month.toLocaleString('pt-BR')} no mês
          </Note>
        </div>
      ),
    },
    {
      key: 'state',
      header: 'Situação',
      render: (p) => {
        const s = providerState(p);
        return (
          <div>
            <OdsBadge tone={s.tone}>{s.label}</OdsBadge>
            {s.tone !== 'success' && <Note>{s.detail}</Note>}
            {p.paused && (
              <div className="flex flex-wrap items-center gap-2">
                <Note>Até {time(p.paused.until)}</Note>
                <RunButton path={`/sms/provedores/${p.key}/retomar`}>Retomar agora</RunButton>
              </div>
            )}
          </div>
        );
      },
    },
    {
      key: 'use',
      header: 'Usar',
      width: COLUMN_WIDTH.number,
      render: (p) => (
        <Switch
          checked={p.enabled}
          disabled={!canWrite || pending}
          onChange={(on) => save(order, on ? disabled.filter((k) => k !== p.key) : [...disabled, p.key])}
          label={<span className="sr-only">Usar {p.label} no envio</span>}
        />
      ),
    },
  ];
  return (
    <div className="grid items-start gap-5 xl:grid-cols-3">
      <div className="flex flex-col gap-5 xl:col-span-2">
        <Card title={several ? 'Provedores de envio' : 'Provedor de envio'} flush>
          <p className="m-0 px-5 pb-3 text-sm text-muted-foreground">
            {several
              ? 'Todos os SMS da plataforma saem pelo primeiro provedor ligado e pronto.'
              : 'Todos os SMS da plataforma saem por ele.'}
          </p>
          <Table
            caption="Provedores de SMS"
            columns={columns}
            rows={providers}
            rowKey={(p) => p.key}
            onRowClick={(p) => onConfigure(p.key)}
            rowLabel={(p) => `Configurar ${p.label}`}
          />
          <div className="px-5 pt-3">
            <Note>
              Fora do ar, com a credencial recusada ou sem saldo, o provedor fica alguns minutos em pausa. Sem
              resposta depois do envio, o SMS fica “Sem confirmação” e não é reenviado sozinho.
            </Note>
          </div>
        </Card>
        <SetupSteps
          steps={[
            {
              title: `Conectar a ${main?.label ?? 'SMS Mais'}`,
              text: 'Token da API do painel do provedor, salvar e testar.',
              done: !!main?.has_key,
              action: main && (
                <Button size="sm" variant="outline" onClick={() => onConfigure(main.key)}>
                  Configurar
                </Button>
              ),
            },
            {
              title: 'Receber os avisos de entrega (webhook)',
              text: 'Cadastre a URL do webhook de entrega no painel do provedor.',
              done: connected.length > 0 && connected.every((p) => !!p.webhook.last_event_at),
              action: (
                <Button size="sm" variant="outline" onClick={() => onTab('conexao')}>
                  Abrir a conexão
                </Button>
              ),
            },
            {
              title: 'Ligar as mensagens',
              text: 'Revise os textos e ligue as ações em Mensagens.',
              done: actions.some((a) => a.ready),
              action: (
                <Button size="sm" variant="outline" onClick={() => onTab('actions')}>
                  Ver mensagens
                </Button>
              ),
            },
          ]}
        />
        <Card title="Texto do SMS">
          <Switch
            checked={stripAccents}
            disabled={!canWrite || pending}
            onChange={(on) => void run('PUT', '/sms/configuracoes', { strip_accents: on })}
            label="Remover acentos"
          />
          <Note>Cada parte é cobrada como um SMS: até 160 caracteres sem acentos e 70 com acentos.</Note>
          {main?.max_chars && (
            <div className="mt-3">
              <Note>
                A {main.label} aceita até {main.max_chars} caracteres e recusa textos maiores. Encurte o texto
                em Mensagens ou contrate o SMS longo.
              </Note>
            </div>
          )}
        </Card>
      </div>
      <div className="flex flex-col gap-5">
        {connected.map((p) => (
          <Card
            key={p.key}
            title={`Conta da ${p.label}`}
            rows={[
              ['Saldo', providerBalance(p)],
              ...(typeof p.snapshot.price === 'number'
                ? [['Preço do SMS', money(p.snapshot.price)] as [string, string]]
                : []),
              [
                'Atualizado',
                p.snapshot.fetched_at ? (
                  <span key="at" title={dateTime(p.snapshot.fetched_at)}>
                    {relative(p.snapshot.fetched_at)}
                  </span>
                ) : (
                  'Nunca'
                ),
              ],
              [
                'Webhook',
                p.webhook.last_event_at
                  ? `último aviso ${relative(p.webhook.last_event_at)}`
                  : 'nenhum aviso ainda',
              ],
            ]}
            footer={
              <Button size="sm" variant="ghost" onClick={() => onConfigure(p.key)}>
                Credenciais e webhook
              </Button>
            }
          >
            {p.snapshot.error && <Note tone="danger">{p.snapshot.error}</Note>}
          </Card>
        ))}
        <Card title="Como funciona">
          <ul className="m-0 list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">
            <li>
              Códigos saem na hora; avisos e lembretes vão pela fila, que tenta de novo quando o provedor está
              fora do ar.
            </li>
            <li>O SMS sem confirmação é consultado no provedor e só sai de novo se ele não o recebeu.</li>
            <li>As credenciais e o webhook ficam na aba Conexão, cifrados no banco.</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
