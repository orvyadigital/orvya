import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BILL_STATUS_LABEL, formatBRL } from '@orvya/shared';
import { Badge } from '@/components/Badge';
import { Row } from '@/components/Row';
import { ListHeader, PagedList } from '@/components/Screen';
import { SelectField } from '@/components/Select';
import { EmptyState } from '@/components/States';
import { Text } from '@/components/Text';
import { FilterSheet, SearchToolbar } from '@/components/Toolbar';
import { api } from '@/lib/api';
import { date, plural } from '@/lib/format';
import { useCursorList, useRefetchOnFocus, type CursorPage } from '@/lib/lists';
import { space } from '@/theme';
import { BILL_TONE, type Bill, type BillsList, type BillStatus } from './bills';
import { chargeStatusLabel } from './charges';
import { sameMoney } from './money';
import { MonthNav } from './MonthNav';

interface BillFilters {
  q: string;
  status: BillStatus | null;
}
export const NO_BILL_FILTERS: BillFilters = { q: '', status: null };

const STATUS_OPTIONS = Object.entries(BILL_STATUS_LABEL).map(([value, label]) => ({
  value: value as BillStatus,
  label,
}));

/** Faturas emitidas no mês ou, na pesquisa, em qualquer mês, com o que já foi pago. */
export function BillsTab({
  month,
  onMonth,
  filters,
  onFilters,
}: {
  month: string;
  onMonth: (month: string) => void;
  filters: BillFilters;
  onFilters: (filters: BillFilters) => void;
}) {
  const [filtering, setFiltering] = useState(false);
  const { q, status } = filters;
  // Como no web, a pesquisa procura em todos os meses: quem tem o número ou o nome nem sempre sabe o mês da emissão.
  const scope = q ? { q } : { month };
  const list = useCursorList<Bill, CursorPage<Bill> & BillsList>({
    queryKey: ['financial', 'bills', scope, status],
    // O servidor devolve todas de uma vez.
    fetchPage: async (_cursor, signal) => ({
      ...(await api.get<BillsList>('/financial/bills', { ...scope, status }, { signal })),
      nextCursor: null,
    }),
    keepPrevious: false,
  });
  useRefetchOnFocus(list.query);
  const found = list.first;
  return (
    <View style={styles.screen}>
      <MonthNav
        month={month}
        onChange={(next) => {
          onMonth(next);
          onFilters({ ...filters, q: '' });
        }}
      />
      <PagedList
        key={month}
        list={list}
        header={
          <ListHeader>
            <SearchToolbar
              term={q}
              onSearch={(next) => onFilters({ ...filters, q: next })}
              searchLabel="Pesquisar faturas"
              filterCount={status ? 1 : 0}
              onFilter={() => setFiltering(true)}
              applied={
                status
                  ? [
                      {
                        key: 'status',
                        label: `Situação: ${BILL_STATUS_LABEL[status]}`,
                        onRemove: () => onFilters({ ...filters, status: null }),
                      },
                    ]
                  : []
              }
            />
            {found && found.count > 0 && (
              <Text tone="muted" style={styles.count}>
                {[
                  plural(found.count, 'fatura', 'faturas'),
                  `${formatBRL(found.totals.net)} líquido`,
                  `${formatBRL(found.totals.paid)} pago`,
                  ...(q ? ['em todos os meses'] : []),
                ].join(' · ')}
              </Text>
            )}
          </ListHeader>
        }
        renderItem={(bill) => <BillRow bill={bill} />}
        empty={
          q || status ? (
            <EmptyState
              illustration="invoice"
              title="Nenhuma fatura encontrada"
              description={
                q
                  ? 'Confira o nome do cliente ou o número da fatura. A pesquisa vale para todos os meses.'
                  : 'Verifique os filtros selecionados.'
              }
            />
          ) : (
            <EmptyState
              illustration="invoice"
              title="Nenhuma fatura emitida neste mês"
              description="As faturas são geradas pelo Orvya no computador e aparecem aqui."
            />
          )
        }
      />
      <FilterSheet
        open={filtering}
        onClose={() => setFiltering(false)}
        title="Filtros das faturas"
        initial={filters}
        cleared={{ ...NO_BILL_FILTERS, q }}
        onApply={onFilters}
      >
        {(draft, change) => (
          <SelectField
            label="Situação"
            clearLabel="Todas as situações"
            value={draft.status}
            options={STATUS_OPTIONS}
            onChange={(next) => change({ status: next })}
          />
        )}
      </FilterSheet>
    </View>
  );
}

function BillRow({ bill }: { bill: Bill }) {
  const when = bill.paidAt ? `paga em ${date(bill.paidAt)}` : `vence em ${date(bill.dueDate)}`;
  const charge = bill.chargeStatus && `Cobrança: ${chargeStatusLabel(bill.chargeStatus)}`;
  const gross = !sameMoney(bill.netValue, bill.grossValue) && `bruto ${formatBRL(bill.grossValue)}`;
  return (
    <Row
      onPress={() => router.push(`/financeiro/faturas/${bill.id}` as Href)}
      accessibilityLabel={[
        `Fatura nº ${bill.number}`,
        bill.client.name,
        formatBRL(bill.netValue),
        gross,
        BILL_STATUS_LABEL[bill.status],
        when,
        charge,
      ]
        .filter(Boolean)
        .join(', ')}
      trailing={
        <View style={styles.trailing}>
          <Text variant="medium">{formatBRL(bill.netValue)}</Text>
          {gross && (
            <Text variant="small" tone="muted" align="right">
              {gross}
            </Text>
          )}
          <Badge tone={BILL_TONE[bill.status]} style={styles.end}>
            {BILL_STATUS_LABEL[bill.status]}
          </Badge>
        </View>
      }
    >
      <Text variant="strong" numberOfLines={2}>
        {bill.client.name}
      </Text>
      <Text>{`Fatura nº ${bill.number}`}</Text>
      <Text variant="small" tone="muted">
        {bill.status === 'CANCELED' ? `emitida em ${date(bill.issueDate)}` : when}
      </Text>
      {charge && (
        <Badge tone="info" wrap>
          {charge}
        </Badge>
      )}
    </Row>
  );
}

const styles = StyleSheet.create({
  // À frente das abas: a sombra e o esmaecido delas cairiam sobre os botões do mês.
  screen: { flex: 1, zIndex: 2 },
  // Alinhado com o texto das linhas do bloco.
  count: { paddingHorizontal: space.lg },
  trailing: { alignItems: 'flex-end', gap: space.xs, maxWidth: '46%' },
  end: { alignSelf: 'flex-end' },
});
