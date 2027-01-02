import { useState } from 'react';
import { EmptyState, Icon, Pagination, RowMenu, SearchBox, Skeleton } from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { FileTypeIcon } from '@/components/FileTypeIcon';
import { date } from '@/lib/format';
import { useIaName } from '@/modules/captain/brand';
import { useCreatedDocuments } from './api';
import { documentContent, documentKey, usePanel } from './panel';

/**
 * Documentos que o Orvya IA criou nas conversas da pessoa (os "Artefatos" da Intercom; 02/01/2027, pedido do dono): o clique
 * abre o documento no painel ao lado, e o menu, a conversa de onde ele saiu.
 */
export function DocumentsView({ onOpenChat }: { onOpenChat: (chatId: string) => void }) {
  const ia = useIaName();
  const panel = usePanel();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const q = useCreatedDocuments(search, page);
  const items = q.data?.items ?? [];
  return (
    <div className="flex flex-col gap-3">
      <SearchBox
        value={search}
        onCommit={(value) => {
          setSearch(value);
          setPage(1);
        }}
        commitDelay={250}
        inputLabel="Pesquisar nos documentos"
        placeholder="Pesquisar pelo título"
        className="w-full"
      />
      {q.isPending && <Skeleton height={54} count={4} />}
      {q.isError && (
        <ErrorCard
          title="Não foi possível carregar os documentos."
          error={q.error}
          onRetry={() => void q.refetch()}
        />
      )}
      {q.data && !items.length && (
        <EmptyState
          compact
          illustration="documents"
          title={search ? 'Nenhum documento encontrado' : 'Nenhum documento ainda'}
          description={
            search
              ? undefined
              : `Peça uma petição, um contrato ou uma notificação: o que o ${ia} criar fica aqui.`
          }
        />
      )}
      {items.length > 0 && (
        <ul aria-label="Documentos criados" className="m-0 flex list-none flex-col p-0">
          {items.map(({ proposal: p, chatId, chatTitle, createdAt }, n) => {
            const file = p.type === 'FILE' ? (p.files.find((f) => f.format === 'PDF') ?? p.files[0]) : null;
            return (
              <li key={`${documentKey(p)}:${n}`} className="captain-created">
                <button
                  type="button"
                  aria-label={`Abrir documento ${p.title}`}
                  aria-pressed={panel.openKey === documentKey(p)}
                  onClick={() => panel.open(documentContent(p))}
                >
                  <span className="captain-doc-icon" aria-hidden>
                    {file ? <FileTypeIcon fileName={file.name} /> : <Icon name="file-alt" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate" title={p.title}>
                      {p.title}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[createdAt && date(createdAt), chatTitle].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </button>
                <RowMenu
                  label={`Opções de ${p.title}`}
                  items={[
                    {
                      label: 'Abrir a conversa',
                      icon: <Icon name="comment-alt" aria-hidden />,
                      onClick: () => onOpenChat(chatId),
                    },
                  ]}
                />
              </li>
            );
          })}
        </ul>
      )}
      {q.data && q.data.total > q.data.perPage && (
        <Pagination page={page} pageSize={q.data.perPage} total={q.data.total} onPage={setPage} />
      )}
    </div>
  );
}
