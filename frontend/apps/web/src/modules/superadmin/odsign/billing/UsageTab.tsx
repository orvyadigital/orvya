import { useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import {
  Badge,
  Button,
  COLUMN_WIDTH,
  EmptyState,
  SearchBox,
  Table,
  Toolbar,
  type Column,
  type MenuItem,
} from '@orvya/ui';
import { money, plural } from '@/lib/format';
import { FilterSectionLayout } from '../../kit';
import { ODS_KEY, useOds } from '../client';
import { odsPath } from '../paths';
import { OdsKpis, OdsPagination } from '../ui';
import { useOdsAsk } from '../shared/actions';
import { unless, type BillingFilters } from './filters';
import {
  envelopes,
  extraName,
  invoiceProgress,
  invoiceSituation,
  monthName,
  usedText,
  USAGE_KIND,
  type UsageAccountRow,
  type UsageInvoiceRow,
  type UsageOverview,
} from './usage';

const EMPTY: Record<UsageOverview['view'], { title: string; description: string }> = {
  accounts: {
    title: 'Nenhuma conta ainda',
    description:
      'Libere o Pague pelo uso ou o excedente na página de uma conta, em Funções. Ela aparece aqui quando ativar.',
  },
  open: { title: 'Nenhuma fatura em aberto', description: 'As faturas fecham no dia 1º de cada mês.' },
  late: { title: 'Nenhuma fatura vencida', description: 'As faturas fecham no dia 1º de cada mês.' },
  all: { title: 'Nenhuma fatura', description: 'As faturas fecham no dia 1º de cada mês.' },
};

/** As contas que pagam por envelope, as faturas do uso e os atrasos. */
export function UsageTab({
  usage,
  filters: f,
  refreshing,
}: {
  usage: UsageOverview;
  filters: BillingFilters;
  refreshing: boolean;
}) {
  const { has, canWrite } = useOds();
  const { askRun, pending } = useOdsAsk();
  const client = useQueryClient();
  const navigate = useNavigate();
  const { stats, counts } = usage;
  const clear = () => f.set({ usage_q: null, usage_page: null });
  const account = (id: number, name: string | null) =>
    has('accounts') ? (
      <Link
        to={odsPath.account(id, 'billing')}
        className="font-medium text-foreground no-underline hover:underline"
      >
        {name}
      </Link>
    ) : (
      <span className="font-medium">{name}</span>
    );
  const about = (i: UsageInvoiceRow) => [
    { label: 'Conta', value: i.account ?? '—' },
    { label: USAGE_KIND[i.kind], value: monthName(i.month) },
    { label: 'Total', value: money(i.total) },
  ];
  const charge = async (i: UsageInvoiceRow) => {
    await askRun(
      {
        title: 'Cobrar esta fatura agora?',
        details: about(i),
        body: [
          'O valor é cobrado já no cartão guardado da conta. Se o cartão não for aceito, a conta é avisada e pode pagar com Pix.',
        ],
        confirm: 'Cobrar no cartão',
      },
      'POST',
      `/cobrancas/uso/${i.id}/cobrar`,
    );
    // O cartão recusado também muda a fatura (tentativas e próxima data).
    void client.invalidateQueries({ queryKey: [...ODS_KEY, 'page', '/cobrancas'] });
  };
  const waive = (i: UsageInvoiceRow) =>
    askRun(
      {
        title: 'Dispensar esta fatura?',
        details: about(i),
        body: [
          'A conta não paga mais este valor, e a cobrança sai do meio de pagamento. Se os envios estavam parados só por ela, voltam.',
          'Não dá para desfazer.',
        ],
        confirm: 'Dispensar fatura',
        danger: true,
      },
      'POST',
      `/cobrancas/uso/${i.id}/dispensar`,
    );
  const menu = (i: UsageInvoiceRow): MenuItem[] => {
    const open = i.status === 'open' && canWrite;
    // Com um pedido em andamento, o que cobra ou dispensa espera a resposta.
    return [
      { label: 'Cobrar no cartão agora', hidden: !open, disabled: pending, onClick: () => void charge(i) },
      {
        label: 'Abrir link de pagamento',
        hidden: !i.invoice_url,
        onClick: () => window.open(i.invoice_url!, '_blank', 'noopener'),
      },
      {
        label: 'Ver conta',
        hidden: !has('accounts'),
        onClick: () => navigate(odsPath.account(i.account_id, 'billing')),
      },
      { separator: true, hidden: !open },
      {
        label: 'Dispensar fatura',
        danger: true,
        hidden: !open,
        disabled: pending,
        onClick: () => void waive(i),
      },
    ];
  };
  const accountColumns: Column<UsageAccountRow>[] = [
    {
      key: 'account',
      header: 'Conta',
      width: COLUMN_WIDTH.secondary,
      render: (a) => (
        <div>
          {account(a.id, a.name)}
          {a.paused && (
            <p className="m-0 mt-0.5">
              <Badge tone="warning">Envios parados</Badge>
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'kind',
      header: 'Tipo',
      render: (a) => (
        <div>
          {a.kind ? USAGE_KIND[a.kind] : 'Não usa mais'}
          {a.kind !== 'usage' && a.plan && <p className="m-0 text-xs text-muted-foreground">{a.plan}</p>}
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Neste mês',
      align: 'right',
      render: (a) => (
        <div>
          <span className="font-medium">{money(a.amount)}</span>
          <p className="m-0 text-xs text-muted-foreground">{usedText(a.envelopes, a.extras)}</p>
        </div>
      ),
    },
    { key: 'open', header: 'Em aberto', align: 'right', render: (a) => (a.open ? money(a.open) : '—') },
    {
      key: 'cap',
      header: 'Limite por mês',
      hideBelow: 'xl',
      render: (a) => (a.kind ? (a.cap === null ? 'sem limite' : envelopes(a.cap)) : '—'),
    },
    { key: 'card', header: 'Cartão', hideBelow: 'xl', render: (a) => a.card ?? 'sem cartão' },
  ];
  const invoiceColumns: Column<UsageInvoiceRow>[] = [
    {
      key: 'account',
      header: 'Conta',
      width: COLUMN_WIDTH.secondary,
      render: (i) => (
        <div>
          {account(i.account_id, i.account)}
          <p className="m-0 text-xs text-muted-foreground">{USAGE_KIND[i.kind]}</p>
        </div>
      ),
    },
    { key: 'month', header: 'Mês', render: (i) => monthName(i.month) },
    {
      key: 'envelopes',
      header: 'Envelopes',
      align: 'right',
      hideBelow: 'xl',
      render: (i) => (
        <div>
          {i.envelopes.toLocaleString('pt-BR')}
          {[...(i.free ? [`${i.free.toLocaleString('pt-BR')} grátis`] : []), ...i.extras.map(extraName)].map(
            (text) => (
              <p key={text} className="m-0 text-xs text-muted-foreground">
                {text}
              </p>
            ),
          )}
        </div>
      ),
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      width: COLUMN_WIDTH.money,
      render: (i) => <span className="font-medium">{money(i.total)}</span>,
    },
    {
      key: 'status',
      header: 'Situação',
      render: (i) => (
        <div>
          <Badge status tone={invoiceSituation(i).tone}>
            {invoiceSituation(i).label}
          </Badge>
          {invoiceProgress(i) && <p className="m-0 text-xs text-muted-foreground">{invoiceProgress(i)}</p>}
        </div>
      ),
    },
  ];
  const empty = usage.q ? (
    <EmptyState
      compact
      filtered
      title="Nenhuma conta encontrada"
      action={
        <Button variant="outline" onClick={clear}>
          Limpar filtros
        </Button>
      }
    />
  ) : (
    <EmptyState compact {...EMPTY[usage.view]} />
  );
  return (
    <>
      <FilterSectionLayout
        group={{
          key: 'usage_view',
          title: 'Ver',
          allLabel: 'Contas',
          options: [
            { value: 'open', label: 'Faturas em aberto', count: counts.open },
            { value: 'late', label: 'Faturas vencidas', count: counts.late },
            { value: 'all', label: 'Todas as faturas', count: counts.all },
          ],
        }}
        value={unless(f.values.usage_view, 'accounts')}
        onChange={(next) => f.set({ usage_view: next, usage_page: null })}
      >
        <Toolbar>
          <SearchBox
            inputLabel="Conta, e-mail, CPF ou CNPJ"
            placeholder="Conta, e-mail, CPF ou CNPJ"
            value={f.values.usage_q}
            onCommit={(value) => f.set({ usage_q: value, usage_page: null })}
          />
        </Toolbar>
        <OdsKpis
          label="Pague pelo uso"
          items={[
            {
              label: 'Contas',
              value: stats.accounts.toLocaleString('pt-BR'),
              hint: `${envelopes(stats.envelopes)} neste mês`,
            },
            { label: 'Pago no mês', value: money(stats.paid_month) },
            {
              label: 'Em aberto',
              value: money(stats.open_value),
            },
            {
              label: 'Vencido',
              value: money(stats.late_value),
              hint: plural(stats.late_count, 'fatura', 'faturas'),
              tone: stats.late_count ? 'danger' : undefined,
            },
          ]}
        />
        {usage.view === 'accounts' ? (
          <Table
            caption="Contas que pagam pelo uso"
            columns={accountColumns}
            rows={usage.accounts}
            rowKey={(a) => String(a.id)}
            refreshing={refreshing}
            getRowLabel={(a) => a.name}
            empty={empty}
          />
        ) : (
          <Table
            caption="Faturas do uso"
            columns={invoiceColumns}
            rows={usage.invoices}
            rowKey={(i) => String(i.id)}
            refreshing={refreshing}
            getRowLabel={(i) => `fatura de ${i.account ?? 'conta excluída'}, ${monthName(i.month)}`}
            rowMenu={menu}
            rowMenuLabel={(i) => `Ações da fatura de ${i.account ?? 'conta excluída'}, ${monthName(i.month)}`}
            empty={empty}
          />
        )}
        <OdsPagination meta={usage.meta} onPage={(page) => f.set({ usage_page: page })} />
      </FilterSectionLayout>
    </>
  );
}
