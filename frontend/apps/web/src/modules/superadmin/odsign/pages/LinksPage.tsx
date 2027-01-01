import { Link, useNavigate } from 'react-router-dom';
import {
  Banner,
  COLUMN_WIDTH,
  copyText,
  EmptyState,
  SearchBox,
  Table,
  Toolbar,
  useToast,
  type Column,
  type MenuItem,
} from '@orvya/ui';
import { date } from '@/lib/format';
import { ErrorCard } from '../../ui';
import { FilterSectionLayout } from '../../kit';
import { useOds, useOdsPage, type OdsPage } from '../client';
import { odsPath } from '../paths';
import { OdsBadge, OdsPagination, useOdsFilters } from '../ui';
import { useOdsAsk } from '../shared/actions';
import { CustomersHeader } from '../shared/CustomersHeader';
import type { OdsCan, OdsCustomerKpis } from '../shared/types';

interface ShortLink {
  id: number;
  link: string;
  label: string;
  url: string;
  custom: boolean;
  /** Null: um dos grátis, criado no site por quem não tem conta. */
  account: { id: number; name: string } | null;
  by: string | null;
  created_at: string | null;
  blocked_at: string | null;
  blocked_by: 'google' | 'team' | null;
}
interface Props {
  kpis: OdsCustomerKpis;
  can: OdsCan;
  links: OdsPage<ShortLink>;
  views: Record<string, string>;
  counts: Record<string, number>;
  /** Link já excluído achado pela pesquisa, com a conta que o tinha. */
  retired: { label: string; at: string | null; account: { id: number; name: string } | null } | null;
}

/** Links curtos de todos os clientes e os grátis do site, para achar de quem é um link denunciado e bloquear. */
export default function LinksPage() {
  const f = useOdsFilters(['q', 'view'] as const, ['view']);
  const q = useOdsPage<Props>('/links-curtos', f.query);
  const { canWrite } = useOds();
  const { askRun } = useOdsAsk();
  const toast = useToast();
  const navigate = useNavigate();
  const p = q.data;
  const change = (l: ShortLink, blocked: boolean) =>
    void askRun(
      {
        title: blocked ? 'Bloquear o link?' : 'Desbloquear o link?',
        details: [
          { label: 'Link', value: l.label },
          { label: 'Destino', value: l.url },
          ...(l.account ? [{ label: 'Conta', value: l.account.name }] : []),
        ],
        body: blocked
          ? [
              `Quem abrir o link vê que ele foi bloqueado por segurança.${l.account ? ' A conta vê o link como Bloqueado e não consegue mudar o destino nem criar outro com o mesmo final.' : ''}`,
            ]
          : [
              l.blocked_by === 'google'
                ? 'O destino foi apontado como perigoso. Confira a página antes: o link volta a abrir na hora.'
                : 'O link volta a abrir na hora.',
            ],
        confirm: blocked ? 'Bloquear' : 'Desbloquear',
        danger: blocked,
      },
      'POST',
      `/links-curtos/${l.id}/bloqueio`,
      { blocked },
    );
  const columns: Column<ShortLink>[] = [
    // O link não abre daqui: o destino pode ser perigoso. Ele se copia no menu.
    { key: 'link', header: 'Link', render: (l) => <span className="font-medium">{l.label}</span> },
    {
      key: 'url',
      header: 'Destino',
      width: COLUMN_WIDTH.primary,
      render: (l) => <span className="[overflow-wrap:anywhere]">{l.url}</span>,
    },
    {
      key: 'account',
      header: 'Conta',
      render: (l) => (
        <div>
          {l.account ? (
            <Link to={odsPath.account(l.account.id)}>{l.account.name}</Link>
          ) : (
            <span className="text-muted-foreground">Grátis no site</span>
          )}
          {l.by && <p className="m-0 text-xs text-muted-foreground">{l.by}</p>}
        </div>
      ),
    },
    { key: 'created', header: 'Criado em', hideBelow: 'lg', render: (l) => date(l.created_at) },
    {
      key: 'status',
      header: 'Situação',
      width: COLUMN_WIDTH.status,
      render: (l) => (
        <div>
          <OdsBadge tone={l.blocked_at ? 'danger' : 'success'}>
            {l.blocked_at ? 'Bloqueado' : 'Ativo'}
          </OdsBadge>
          {l.blocked_by && (
            <p className="m-0 text-xs text-muted-foreground">
              {l.blocked_by === 'google' ? 'pela verificação automática' : 'pela equipe'}
            </p>
          )}
        </div>
      ),
    },
  ];
  const menu = (l: ShortLink): MenuItem[] => [
    {
      label: 'Copiar',
      onClick: () => void copyText(l.link, toast, 'Link copiado.'),
    },
    {
      label: 'Abrir conta',
      hidden: !l.account,
      onClick: () => navigate(odsPath.account(l.account!.id)),
    },
    { separator: true, hidden: !canWrite },
    {
      label: l.blocked_at ? 'Desbloquear' : 'Bloquear',
      danger: !l.blocked_at,
      hidden: !canWrite,
      onClick: () => change(l, !l.blocked_at),
    },
  ];
  return (
    <>
      <CustomersHeader page="links" kpis={p?.kpis} can={p?.can} />
      {p?.retired && (
        <div className="mb-4">
          <Banner tone="info">
            {p.retired.label} foi excluído em {p.retired.at}
            {p.retired.account && (
              <>
                {' '}
                pela conta <Link to={odsPath.account(p.retired.account.id)}>{p.retired.account.name}</Link>
              </>
            )}
            . Ninguém mais pode usar este final{p.retired.account ? ', só a mesma conta' : ''}.
          </Banner>
        </div>
      )}
      <FilterSectionLayout
        group={{
          key: 'view',
          title: 'Mostrar',
          allLabel: p?.views.all ?? 'Todos',
          options: Object.entries(p?.views ?? {})
            .filter(([value]) => value !== 'all')
            .map(([value, label]) => ({ value, label, count: p?.counts[value] ?? 0 })),
        }}
        value={f.values.view}
        onChange={(view) => f.set({ view })}
      >
        <Toolbar>
          <SearchBox
            inputLabel="Link, destino ou conta"
            placeholder="Link, destino ou conta"
            value={f.values.q}
            minLength={2}
            onCommit={(value) => f.set({ q: value })}
          />
        </Toolbar>
        <Table
          caption="Links curtos"
          columns={columns}
          rows={p?.links.data ?? []}
          rowKey={(l) => String(l.id)}
          loading={!p && !q.isError}
          refreshing={q.isPlaceholderData}
          error={q.isError && !p ? <ErrorCard error={q.error} onRetry={q.refetch} /> : undefined}
          getRowLabel={(l) => l.label}
          rowMenu={menu}
          rowMenuLabel={(l) => `Ações para ${l.label}`}
          empty={
            <EmptyState
              compact
              filtered={f.active}
              title={f.active || f.values.view ? 'Nenhum link curto encontrado' : 'Nenhum link curto criado'}
            />
          }
        />
        <OdsPagination meta={p?.links.meta} onPage={(page) => f.set({ page })} />
      </FilterSectionLayout>
    </>
  );
}
