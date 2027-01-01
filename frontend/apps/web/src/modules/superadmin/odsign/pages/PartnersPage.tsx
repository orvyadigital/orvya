import { useState } from 'react';
import {
  Avatar,
  Badge,
  COLUMN_WIDTH,
  copyText,
  EmptyState,
  FilterChoice,
  FilterItems,
  Table,
  Toolbar,
  useToast,
  type Column,
  type MenuItem,
} from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { money } from '@/lib/format';
import { ErrorCard } from '../../ui';
import { useOds, useOdsPage } from '../client';
import { OdsKpis, useOdsFilters } from '../ui';
import { useOdsAsk } from '../shared/actions';
import { DownloadButton, monthLabel, OpenButton } from '../plans/common';
import { PartnerDrawer } from '../plans/PartnerDrawer';
import { PlansHeader } from '../plans/PlansHeader';
import type { OdsPartner, PartnersProps } from '../plans/types';

/** Quem indica clientes pelo link do site, com a comissão do mês sobre os pagamentos confirmados. */
export default function PartnersPage() {
  const f = useOdsFilters(['mes'] as const);
  const q = useOdsPage<PartnersProps>('/planos/parceiros', f.query);
  const { canWrite } = useOds();
  const { askRun } = useOdsAsk();
  const toast = useToast();
  const [editing, setEditing] = useState<OdsPartner | 'new' | null>(null);
  const p = q.data;
  const canCreate = canWrite && !!p;
  const remove = (x: OdsPartner) =>
    void askRun(
      {
        title: `Excluir ${x.name}?`,
        details: [
          { label: 'Parceiro', value: x.name },
          { label: 'Código', value: x.code },
        ],
        body: [
          'O parceiro sai de vez e o link de indicação deixa de valer. As contas indicadas continuam, sem o vínculo com ele (e fora da comissão).',
          'Não dá para desfazer.',
        ],
        confirm: 'Excluir',
        danger: true,
      },
      'DELETE',
      `/planos/parceiros/${x.id}`,
    );
  const columns: Column<OdsPartner>[] = [
    {
      key: 'name',
      header: 'Parceiro',
      width: COLUMN_WIDTH.secondary,
      render: (x) => (
        <div className="flex items-center gap-3">
          <Avatar name={x.name} decorative />
          <div className="min-w-0">
            <OpenButton onClick={() => setEditing(x)}>{x.name}</OpenButton>{' '}
            {x.status !== 'active' && <Badge>Inativo</Badge>}
            <p className="m-0 text-xs text-muted-foreground">{x.code}</p>
          </div>
        </div>
      ),
    },
    { key: 'coupon', header: 'Cupom', render: (x) => x.coupon ?? '—' },
    {
      key: 'pct',
      header: 'Comissão',
      align: 'right',
      render: (x) => `${x.commission_pct.toLocaleString('pt-BR')}%`,
    },
    {
      key: 'accounts',
      header: 'Contas',
      align: 'right',
      render: (x) => (x.report?.accounts ?? 0).toLocaleString('pt-BR'),
    },
    {
      key: 'revenue',
      header: 'Receita no mês',
      align: 'right',
      render: (x) => money(x.report?.revenue ?? 0),
    },
    {
      key: 'commission',
      header: 'Comissão no mês',
      align: 'right',
      render: (x) => money(x.report?.commission ?? 0),
    },
  ];
  const menu = (x: OdsPartner): MenuItem[] => [
    { label: canWrite ? 'Editar' : 'Ver dados', onClick: () => setEditing(x) },
    { label: 'Copiar link', onClick: () => void copyText(x.link, toast, 'Link copiado.') },
    { separator: true, hidden: !canWrite },
    { label: 'Excluir', danger: true, hidden: !canWrite, onClick: () => remove(x) },
  ];
  return (
    <>
      <PlansHeader
        page="partners"
        actions={canCreate && <AddButton label="Adicionar parceiro" onClick={() => setEditing('new')} />}
      />
      {p && (
        <>
          <Toolbar>
            <FilterItems
              fields={[
                {
                  key: 'mes',
                  title: 'Mês',
                  value: monthLabel(p.month),
                  onClear: f.values.mes ? f.clear : undefined,
                  children: (
                    <FilterChoice
                      label="Mês"
                      value={p.month}
                      options={p.months.map((m) => ({ value: m, label: monthLabel(m) }))}
                      onChange={(mes) => f.set({ mes })}
                    />
                  ),
                },
              ]}
            />
            <div className="ml-auto">
              <DownloadButton
                path="/planos/parceiros/comissao"
                query={{ mes: p.month }}
                name={`comissao-parceiros-${p.month}.csv`}
                label="Comissão em CSV"
              />
            </div>
          </Toolbar>
          <OdsKpis
            label="Parceiros do ODSign"
            items={[
              {
                label: 'Contas indicadas',
                value: p.totals.accounts.toLocaleString('pt-BR'),
                hint: 'por todos os parceiros',
              },
              {
                label: 'Receita no mês',
                value: money(p.totals.revenue),
                hint: `pagamentos confirmados em ${monthLabel(p.month).toLowerCase()}`,
              },
              { label: 'Comissão do mês', value: money(p.totals.commission), hint: 'pagamento manual' },
            ]}
          />
        </>
      )}
      <Table
        caption="Parceiros do ODSign"
        columns={columns}
        rows={p?.partners ?? []}
        rowKey={(x) => String(x.id)}
        loading={!p && !q.isError}
        refreshing={q.isPlaceholderData}
        error={q.isError && !p ? <ErrorCard error={q.error} onRetry={q.refetch} /> : undefined}
        getRowLabel={(x) => x.name}
        rowMenu={menu}
        rowMenuLabel={(x) => `Ações para ${x.name}`}
        empty={
          <EmptyState
            compact
            title="Nenhum parceiro cadastrado"
            action={canCreate && <AddButton label="Adicionar parceiro" onClick={() => setEditing('new')} />}
          />
        }
      />
      {editing && p && (
        <PartnerDrawer
          partner={editing === 'new' ? null : editing}
          coupons={p.coupons}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}
