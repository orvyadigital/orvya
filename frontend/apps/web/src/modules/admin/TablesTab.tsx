import { BulkTable as Table } from '@/components/BulkTable';
import { AddButton } from '@/components/AddButton';
import { ErrorCard } from '@/components/ErrorCard';
import { SettingsActions } from '@/components/SettingsSection';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import type { ActivityTitleItem, ActivityTitleType } from '@orvya/shared';
import { Icon, EmptyState, CircleIconButton, useConfirm, useToast, COLUMN_WIDTH } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { TitleItemModal } from '../activities/TitleItemModal';
import { titleItemsKey, titleItemsPath, useTitleItems } from '../activities/title-items';
import { TABLE_SECTIONS } from './adminTabs';

const EVENTS = TABLE_SECTIONS.find((item) => item.slug === 'events')!;

/** Configurações › Títulos de tarefas, eventos, prazos e audiências: cada tabela é um item do menu. */
export default function TablesTab() {
  const params = useParams();
  const { type, label } = TABLE_SECTIONS.find((item) => item.slug === params['*']) ?? EVENTS;
  return <TitleItemsTable key={type} type={type} name={label.toLocaleLowerCase('pt-BR')} />;
}

/** `name`: o nome da tabela no meio da frase ("eventos"). */
function TitleItemsTable({ type, name }: { type: ActivityTitleType; name: string }) {
  const items = useTitleItems(type);
  const [modal, setModal] = useState<ActivityTitleItem | 'new' | null>(null);
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`${titleItemsPath(type)}/${id}`),
    onMutate: () => toast.loading('Excluindo item…'),
    onSuccess: (_r, _v, toastId) => {
      qc.invalidateQueries({ queryKey: titleItemsKey(type) });
      toast.success('Item excluído.', { id: toastId });
    },
    onError: (error, _v, toastId) => toast.error(errorMessage(error), { id: toastId }),
  });
  return (
    <>
      <SettingsActions>
        <AddButton label="Cadastrar item" onClick={() => setModal('new')} />
      </SettingsActions>
      {items.isError ? (
        <ErrorCard error={items.error} onRetry={() => items.refetch()} />
      ) : (
        <Table<ActivityTitleItem>
          selectionScope={type}
          onBulkComplete={() => qc.invalidateQueries({ queryKey: titleItemsKey(type) })}
          bulkActions={[
            {
              label: 'Excluir itens',
              one: 'Excluir item',
              danger: true,
              confirmation: 'Os títulos das atividades já salvas serão preservados.',
              run: (row) => api.del(`${titleItemsPath(type)}/${row.id}`),
            },
          ]}
          caption={`Títulos de ${name}`}
          rows={items.data ?? []}
          loading={items.isLoading || items.isPlaceholderData}
          rowKey={(item) => item.id}
          onRowClick={setModal}
          columns={[
            {
              key: 'name',
              header: 'Título',
              width: COLUMN_WIDTH.primary,
              render: (item) => <span className="list-title">{item.name}</span>,
            },
            {
              key: 'defaultDescription',
              header: 'Observação padrão',
              render: (item) => (
                <span className="line-clamp-2 whitespace-pre-line text-muted-foreground">
                  {item.defaultDescription || '—'}
                </span>
              ),
            },
          ]}
          actions={(item) => (
            <>
              <CircleIconButton label="Editar item" onClick={() => setModal(item)}>
                <Icon name="edit" />
              </CircleIconButton>
              <CircleIconButton
                label="Excluir item"
                disabled={remove.isPending}
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'Excluir item',
                      message: `Excluir “${item.name}” da tabela de ${name}? Os títulos das atividades já salvas serão preservados.`,
                      confirmLabel: 'Excluir',
                      danger: true,
                    })
                  )
                    remove.mutate(item.id);
                }}
              >
                <Icon name="trash-alt" />
              </CircleIconButton>
            </>
          )}
          empty={
            <EmptyState
              compact
              illustration="settings"
              title="Nenhum item cadastrado"
              description={`Cadastre os títulos que poderão ser selecionados em ${name}.`}
            />
          }
        />
      )}
      {modal && (
        <TitleItemModal
          type={type}
          item={modal === 'new' ? undefined : modal}
          onClose={() => setModal(null)}
        />
      )}
    </>
  );
}
