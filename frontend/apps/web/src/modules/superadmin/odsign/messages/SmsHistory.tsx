import {
  Badge,
  Button,
  COLUMN_WIDTH,
  EmptyState,
  FilterButton,
  SearchBox,
  Table,
  Toolbar,
  type Column,
} from '@orvya/ui';
import { dateTime, plural, time } from '@/lib/format';
import { useOds } from '../client';
import { OdsBadge, OdsPagination } from '../ui';
import { AccountName, Note, RunButton } from './shared';
import { SMS_TONE, type SmsMessage, type SmsPageProps } from './types';

const ATTEMPTS: Record<string, string> = {
  accepted: 'aceitou',
  rejected: 'recusou',
  unavailable: 'fora do ar',
  uncertain: 'sem confirmação',
  skipped: 'pulado',
};
const showError = (m: SmsMessage) => !!m.error && ['failed', 'skipped', 'uncertain'].includes(m.status);
const when = (m: SmsMessage) =>
  m.delivered_at ? `entregue ${time(m.delivered_at)}` : m.sent_at ? `enviado ${time(m.sent_at)}` : '';
/** Uma tentativa por linha: quem recebeu o pedido e o que respondeu. */
const attempts = (m: SmsMessage) =>
  m.attempts.map((a) =>
    [
      `${a.provider} ${ATTEMPTS[a.outcome ?? ''] ?? ''}`.trim(),
      a.at && `às ${time(a.at)}`,
      a.detail && `(${a.detail})`,
    ]
      .filter(Boolean)
      .join(' '),
  );

export type SmsFilterKey = 'q' | 'status' | 'action' | 'provider';

/** Histórico de SMS de todas as contas: texto (códigos mascarados), partes, provedor, tentativas, entrega e resposta. */
export function SmsHistory({
  messages,
  actions,
  providers,
  kpis,
  filters,
  refreshing,
  onChange,
}: Pick<SmsPageProps, 'messages' | 'actions' | 'providers' | 'kpis'> & {
  filters: Record<SmsFilterKey, string>;
  refreshing?: boolean;
  onChange: (patch: Partial<Record<SmsFilterKey | 'page', string | number | null>>) => void;
}) {
  const { has } = useOds();
  const clear = () => onChange({ q: null, status: null, action: null, provider: null });
  const filtered = Object.values(filters).some(Boolean);
  const count = (n: number) => n || undefined;
  const columns: Column<SmsMessage>[] = [
    {
      key: 'at',
      header: 'Data',
      width: COLUMN_WIDTH.dateTime,
      render: (m) => dateTime(m.created_at),
    },
    {
      key: 'to',
      header: 'Para',
      render: (m) => (
        <div>
          {m.to || '—'}
          {m.who && <Note>{m.who}</Note>}
        </div>
      ),
    },
    {
      key: 'account',
      header: 'Conta',
      hideBelow: 'xl',
      render: (m) => (
        <div>
          <AccountName account={m.account} linked={has('accounts')} />
          {m.counts_quota && m.account && <Note>conta na cota</Note>}
        </div>
      ),
    },
    {
      key: 'message',
      header: 'Mensagem',
      width: '32%',
      hideBelow: 'md',
      render: (m) => (
        <div>
          <span className="font-medium">{m.action_label}</span>
          {m.body && (
            <>
              <p
                className="m-0 line-clamp-3 text-xs text-muted-foreground [overflow-wrap:anywhere]"
                title={m.body}
              >
                {m.body}
              </p>
              <Note>{plural(m.segments, 'parte', 'partes')}</Note>
            </>
          )}
          {m.reply && (
            <p className="m-0 mt-1 text-xs text-primary-text [overflow-wrap:anywhere]">
              Resposta: {m.reply}
              {m.replied_at && ` (${dateTime(m.replied_at)})`}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      render: (m) => {
        const extra = showError(m) ? null : m.error || m.status_detail;
        return (
          <div>
            <OdsBadge tone={SMS_TONE[m.status] ?? 'neutral'}>{m.status_label}</OdsBadge>
            {when(m) && <Note>{when(m)}</Note>}
            {m.provider_label && (
              <Note>
                via {m.provider_label} {m.fallback && <Badge tone="info">reserva</Badge>}
              </Note>
            )}
            {m.attempts.length > 1 && attempts(m).map((text, i) => <Note key={i}>{text}</Note>)}
            {extra && <Note>{extra}</Note>}
            {showError(m) && <Note tone={m.status === 'uncertain' ? 'warning' : 'danger'}>{m.error}</Note>}
            {m.can_check && (
              <RunButton path={`/sms/mensagens/${m.id}/consultar`} variant="ghost">
                Consultar situação
              </RunButton>
            )}
          </div>
        );
      },
    },
  ];
  return (
    <>
      <Toolbar>
        <SearchBox
          inputLabel="Pesquisar SMS"
          placeholder="Celular, conta ou texto"
          value={filters.q}
          onCommit={(q) => onChange({ q: q || null })}
        />
        <FilterButton
          title="Filtros do histórico"
          value={{ status: filters.status, action: filters.action, provider: filters.provider }}
          onApply={(v) =>
            onChange({ status: v.status || null, action: v.action || null, provider: v.provider || null })
          }
          onClear={() => onChange({ status: null, action: null, provider: null })}
          groups={[
            {
              key: 'status',
              title: 'Situação',
              allLabel: 'Todos',
              options: [
                { value: 'delivered', label: 'Entregues' },
                { value: 'pending', label: 'A caminho' },
                { value: 'uncertain', label: 'Sem confirmação', count: count(kpis.uncertain) },
                { value: 'failed', label: 'Falhas', count: count(kpis.failed) },
                { value: 'skipped', label: 'Não enviados', count: count(kpis.skipped) },
                { value: 'replied', label: 'Respostas', count: count(kpis.replies) },
              ],
            },
            {
              key: 'action',
              title: 'Ação',
              allLabel: 'Todas as ações',
              options: actions.map((a) => ({ value: a.key, label: a.label })),
            },
            {
              key: 'provider',
              title: 'Provedor',
              allLabel: 'Todos os provedores',
              options: [
                ...providers.map((p) => ({ value: p.key, label: p.label })),
                { value: 'firebase', label: 'Firebase' },
              ],
            },
          ]}
        />
      </Toolbar>
      <Table
        caption="Histórico de SMS"
        columns={columns}
        rows={messages.data}
        rowKey={(m) => String(m.id)}
        refreshing={refreshing}
        empty={
          filtered ? (
            <EmptyState
              filtered
              title="Nenhum SMS encontrado"
              description="Ajuste a pesquisa ou os filtros."
              action={
                <Button variant="outline" onClick={clear}>
                  Limpar filtros
                </Button>
              }
            />
          ) : (
            <EmptyState
              title="Nenhum SMS aqui"
              description="Os envios por SMS (códigos, convites, lembretes e cobranças) aparecem aqui com o provedor e a situação de entrega."
            />
          )
        }
      />
      <OdsPagination meta={messages.meta} onPage={(page) => onChange({ page })} />
    </>
  );
}
