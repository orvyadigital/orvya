import { BulkTable as Table } from '@/components/BulkTable';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { PUBLICATION_SCOPE_LABEL } from '@orvya/shared';
import {
  Icon,
  Badge,
  Banner,
  Button,
  EmptyState,
  CircleIconButton,
  useConfirm,
  useToast,
  COLUMN_WIDTH,
} from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { SettingsActions } from '@/components/SettingsSection';
import { api, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { useMembers } from '@/lib/lookups';
import { AdminLayout } from '@/modules/admin/AdminLayout';
import { SearchFormModal } from './SearchFormModal';
import type { PublicationSearch } from './types';

/** Configurações › Publicações: nomes pesquisados nos diários oficiais. */
export default function PublicationSettingsPage() {
  const navigate = useNavigate();
  const perms = usePerms();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { name, data: members } = useMembers();
  // Quem saiu ou foi desativado segue na lista e não recebe nada. Sem os membros carregados, não dá para afirmar.
  const unattended = (r: PublicationSearch) =>
    !r.recipientIds.length ||
    (!!members && !members.some((m) => m.status === 'ACTIVE' && r.recipientIds.includes(m.userId)));
  const [form, setForm] = useState<{ initial: PublicationSearch | null } | null>(null);
  const canAccess = perms.can('publications.access');
  const q = useQuery({
    queryKey: ['publication-searches'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<{
        items: PublicationSearch[];
        limit: number;
        used: number;
        provider: { name: string; automatic: boolean };
        /** Escritório suspenso ou cancelado: a captura está parada. */
        paused?: boolean;
      }>('/publication-searches', undefined, { signal }),
    enabled: canAccess,
  });
  const del = useMutation({
    mutationFn: (id: string) => api.del(`/publication-searches/${id}`),
    onMutate: () => toast.loading('Excluindo pesquisa…'),
    onSuccess: (_r, _v, id) => {
      toast.success('Pesquisa excluída.', { id });
      qc.invalidateQueries({ queryKey: ['publication-searches'] });
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  const data = canAccess ? q.data : undefined;
  const full = !!data && data.used >= data.limit;
  // Com a captura parada, a falha guardada é antiga e não há próxima captura a prometer.
  const captureFailures = data?.paused
    ? 0
    : (data?.items ?? []).filter((r) => r.isActive && !!r.lastError).length;
  const add = (
    <Button onClick={() => setForm({ initial: null })} disabled={perms.readOnly || full}>
      Cadastrar nome
    </Button>
  );

  return (
    <AdminLayout>
      {/* Sem nomes, o botão fica só no estado vazio. */}
      {!!data?.items.length && <SettingsActions>{add}</SettingsActions>}
      <div className="flex flex-col gap-5">
        {data && (
          <p className="muted" style={{ margin: 0 }}>
            <strong>{data.used}</strong> de <strong>{data.limit}</strong> nomes do plano em uso.
          </p>
        )}
        {data && data.limit === 0 && (
          <Banner action={<Button onClick={() => navigate('/app/plan')}>Conhecer planos</Button>}>
            Seu plano não inclui nomes para pesquisa de publicações.
          </Banner>
        )}
        {data && !data.provider.automatic && (
          <Banner tone="gray">
            A captura automática ainda não está disponível. Use <strong>Importar</strong> em Publicações (CSV
            ou JSON).
          </Banner>
        )}
        {data?.paused && !!data.items.length && (
          <Banner tone="warning" title="A captura de publicações está pausada">
            Ela volta quando a assinatura for regularizada e relê o período, sem perder publicações.
          </Banner>
        )}
        {captureFailures > 0 && (
          <Banner
            tone="warning"
            title={
              captureFailures === 1
                ? 'A última captura de publicações falhou para 1 nome'
                : `A última captura de publicações falhou para ${captureFailures} nomes`
            }
          >
            O diário oficial não respondeu. A próxima captura relê o período, sem perder publicações.
          </Banner>
        )}
        {!canAccess ? (
          <EmptyState
            illustration="lock"
            title="Você não tem acesso às publicações"
            description="Seu perfil não permite ver publicações. Fale com o administrador do escritório."
          />
        ) : q.isError && !data ? (
          <ErrorCard error={q.error} onRetry={() => q.refetch()} />
        ) : !data ? null : !data.items.length ? (
          <EmptyState
            illustration="publications"
            title="Você ainda não cadastrou nomes para receber publicações"
            description="Cadastre o nome e a OAB a acompanhar nos diários oficiais."
            action={add}
          />
        ) : (
          <>
            <Table<PublicationSearch>
              selectionScope="publication-searches"
              onBulkComplete={() => qc.invalidateQueries({ queryKey: ['publication-searches'] })}
              bulkActions={
                perms.readOnly
                  ? []
                  : [
                      {
                        label: 'Excluir pesquisas',
                        one: 'Excluir pesquisa',
                        danger: true,
                        run: (row) => api.del(`/publication-searches/${row.id}`),
                      },
                    ]
              }
              rowKey={(r) => r.id}
              rows={data.items}
              columns={[
                {
                  key: 'name',
                  header: 'Nome',
                  render: (r) => (
                    <>
                      <strong>{r.name}</strong>
                      <div className="muted">
                        {r.personKind === 'PF' ? 'Pessoa física' : 'Pessoa jurídica'}
                        {r.homonymRisk ? ' · possui homônimos' : ''}
                      </div>
                    </>
                  ),
                },
                {
                  key: 'oab',
                  header: 'OAB',
                  width: COLUMN_WIDTH.code,
                  render: (r) => (r.oabNumber ? `${r.oabNumber}/${r.oabUf}` : '—'),
                },
                {
                  key: 'scope',
                  width: '17%',
                  header: 'Abrangência',
                  render: (r) =>
                    `${PUBLICATION_SCOPE_LABEL[r.scope]}${r.states.length ? `: ${r.states.join(', ')}` : ''}`,
                },
                {
                  key: 'rec',
                  header: 'Quem recebe',
                  width: '17%',
                  render: (r) => (
                    <>
                      {r.recipientIds.map((id) => name(id)).join(', ')}
                      {unattended(r) && (
                        <div>
                          <Badge tone="danger">Ninguém recebe os avisos</Badge>
                        </div>
                      )}
                    </>
                  ),
                },
                {
                  key: 'status',
                  header: 'Situação',
                  width: COLUMN_WIDTH.status,
                  render: (r) =>
                    !r.isActive ? (
                      <Badge status>Inativa</Badge>
                    ) : data.paused ? (
                      <Badge status tone="warning">
                        Pausada
                      </Badge>
                    ) : new Date(r.activeFrom) > new Date() ? (
                      <Badge status tone="warning">
                        Ativa a partir de {dateTime(r.activeFrom)}
                      </Badge>
                    ) : r.lastError ? (
                      <span
                        title={r.lastErrorAt ? `${r.lastError} (${dateTime(r.lastErrorAt)})` : r.lastError}
                      >
                        <Badge status tone="danger">
                          Falha na captura
                        </Badge>
                      </span>
                    ) : (
                      <Badge status tone="success">
                        Ativa
                      </Badge>
                    ),
                },
              ]}
              actions={(r) => (
                <>
                  <CircleIconButton
                    label="Editar"
                    onClick={() => setForm({ initial: r })}
                    disabled={perms.readOnly}
                  >
                    <Icon name="edit" />
                  </CircleIconButton>
                  <CircleIconButton
                    label="Excluir"
                    disabled={perms.readOnly}
                    onClick={async () => {
                      if (
                        await confirm({
                          title: 'Excluir pesquisa?',
                          message: 'Você deixará de receber publicações para este nome.',
                          confirmLabel: 'Excluir mesmo assim',
                          danger: true,
                        })
                      )
                        del.mutate(r.id);
                    }}
                  >
                    <Icon name="trash-alt" />
                  </CircleIconButton>
                </>
              )}
            />
          </>
        )}
      </div>
      {form && (
        <SearchFormModal
          initial={form.initial}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            qc.invalidateQueries({ queryKey: ['publication-searches'] });
            qc.invalidateQueries({ queryKey: ['auth', 'me'] });
          }}
        />
      )}
    </AdminLayout>
  );
}
