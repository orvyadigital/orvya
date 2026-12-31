import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Badge,
  Button,
  COLUMN_WIDTH,
  EmptyState,
  Icon,
  PageHeader,
  Pagination,
  Sub,
  Table,
  type BadgeTone,
  type Column,
  type FilterGroup,
} from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import { usePagedQuery } from '@/lib/usePagedQuery';
import { STATUS as DEBT_STATUS, STATUS_TONE as DEBT_TONE } from './CalculationsPage';
import { CalculationsSearch, descriptionColumn, useCalculationFilters } from './listParts';
import {
  brl,
  RGPS_STATUS_LABEL,
  RGPS_STATUS_TONE,
  rgpsPath,
  type RgpsKind,
  type RgpsStatus,
} from './rgps/api';

type SavedType = 'DEBT' | RgpsKind;

type Item = {
  id: string;
  type: SavedType;
  typeLabel: string;
  description: string;
  status: string;
  summaryLabel: string | null;
  summaryValue: string | null;
  matter: { id: string; title: string } | null;
  contact: { id: string; name: string } | null;
  updatedAt: string;
  canManage: boolean;
};
type Page = { items: Item[]; total: number; offset: number; limit: number };

const TYPE_LABEL: Record<SavedType, string> = {
  DEBT: 'Atualização judicial',
  BENEFICIOS: 'RGPS Benefícios',
  ATRASADOS: 'RGPS Atrasados',
  VALOR_CAUSA: 'Valor da causa (RGPS)',
};
const TYPE_TONE: Record<SavedType, BadgeTone> = {
  DEBT: 'neutral',
  BENEFICIOS: 'primary',
  ATRASADOS: 'warning',
  VALOR_CAUSA: 'warning',
};

const FILTER_GROUPS: FilterGroup[] = [
  {
    key: 'type',
    title: 'Calculadora',
    allLabel: 'Todas as calculadoras',
    options: Object.entries(TYPE_LABEL).map(([value, label]) => ({ value, label })),
  },
];

export const savedPath = (item: Pick<Item, 'id' | 'type'>) =>
  item.type === 'DEBT' ? `/app/calculos/${item.id}` : rgpsPath(item.type, item.id);

/** Meus cálculos: os de atualização judicial e os previdenciários numa lista só, com busca e filtro por calculadora. */
export default function SavedCalculationsPage() {
  const navigate = useNavigate();
  const filters = useCalculationFilters('type');
  const { filter: type, appliedQ, links, filtering } = filters;
  const { query, rows, total, pagination } = usePagedQuery({
    queryKey: ['saved-calculations', appliedQ, type, links.matterId, links.contactId],
    queryFn: ({ limit }, signal, offset) =>
      api.get<Page>(
        '/saved-calculations',
        { q: appliedQ || undefined, type: type || undefined, ...links, offset, limit },
        { signal },
      ),
  });
  const grand = useQuery({
    queryKey: ['saved-calculations', 'grand-total'],
    queryFn: ({ signal }) => api.get<Page>('/saved-calculations', { limit: 1 }, { signal }),
  });
  const empty = !query.isLoading && !query.isError && grand.data?.total === 0;
  const columns: Column<Item>[] = [
    descriptionColumn,
    {
      key: 'type',
      header: 'Calculadora',
      width: COLUMN_WIDTH.code,
      render: (r) => <Badge tone={TYPE_TONE[r.type]}>{TYPE_LABEL[r.type] ?? r.typeLabel}</Badge>,
    },
    {
      key: 'status',
      header: 'Situação',
      width: COLUMN_WIDTH.status,
      render: (r) =>
        r.type === 'DEBT' ? (
          <Badge status tone={DEBT_TONE[r.status] ?? 'neutral'}>
            {DEBT_STATUS[r.status] ?? r.status}
          </Badge>
        ) : (
          <Badge status tone={RGPS_STATUS_TONE[r.status as RgpsStatus] ?? 'neutral'}>
            {RGPS_STATUS_LABEL[r.status as RgpsStatus] ?? r.status}
          </Badge>
        ),
    },
    {
      key: 'updatedAt',
      header: 'Atualização',
      width: COLUMN_WIDTH.date,
      render: (r) => date(r.updatedAt),
    },
    {
      key: 'summary',
      header: 'Resultado',
      width: COLUMN_WIDTH.money,
      align: 'right',
      render: (r) =>
        r.summaryLabel ? (
          <span className="flex flex-col items-end">
            {r.summaryValue !== null && (
              <span className="whitespace-nowrap tabular-nums">{brl(r.summaryValue)}</span>
            )}
            <Sub>{r.summaryLabel}</Sub>
          </span>
        ) : (
          '—'
        ),
    },
  ];
  return (
    <>
      <PageHeader
        title="Meus cálculos"
        actions={
          <Button icon={<Icon name="plus" />} onClick={() => navigate('/app/calculos')}>
            Novo cálculo
          </Button>
        }
      />
      {empty && !filtering ? (
        <EmptyState
          illustration="calculations"
          title="Nenhum cálculo salvo"
          action={
            <Button icon={<Icon name="calculator" />} onClick={() => navigate('/app/calculos')}>
              Escolher calculadora
            </Button>
          }
        />
      ) : (
        <>
          <CalculationsSearch
            filters={filters}
            groups={FILTER_GROUPS}
            total={total}
            grandTotal={grand.data?.total ?? total}
          />
          <Table
            caption="Meus cálculos"
            columns={columns}
            rows={rows}
            rowKey={(r) => `${r.type}-${r.id}`}
            loading={query.isLoading || query.isPlaceholderData}
            error={
              query.isError ? <ErrorCard error={query.error} onRetry={() => query.refetch()} /> : undefined
            }
            onRowClick={(r) => navigate(savedPath(r))}
            getRowLabel={(r) => r.description || 'Cálculo sem descrição'}
            empty={<EmptyState compact illustration="filter" title="Nenhum cálculo encontrado" />}
          />
          <Pagination {...pagination} />
        </>
      )}
    </>
  );
}
