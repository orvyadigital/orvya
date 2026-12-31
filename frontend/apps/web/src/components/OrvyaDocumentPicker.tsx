import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Checkbox, EmptyState, ErrorState, Modal, ModalActions, SearchBox, Spinner } from '@orvya/ui';
import { FileTypeIcon } from '@/components/FileTypeIcon';
import { PICKER_LIST, PICKER_MODAL, PICKER_ROW, pickerConfirmLabel } from '@/components/filePicker';
import { api, errorMessage } from '@/lib/api';
import { bytes } from '@/lib/format';
import type { DocumentItem } from '@/modules/documents/types';

/** Documento do escritório como aparece no seletor e nas listas de documentos anexados. */
export interface OrvyaDocumentRef {
  id: string;
  description: string;
  kind: DocumentItem['kind'];
  fileName: string | null;
  mimeType?: string | null;
  sizeBytes: number | null;
  url?: string | null;
}

/** Nome usado no ícone e na linha de apoio: o arquivo, o PDF do documento padrão ou "Link". */
export const orvyaDocumentFileName = (d: Pick<OrvyaDocumentRef, 'kind' | 'fileName' | 'description'>) =>
  d.fileName ?? (d.kind === 'LINK' ? 'Link' : `${d.description}.pdf`);

interface Props {
  onClose: () => void;
  onPick: (docs: OrvyaDocumentRef[]) => void;
  excludeIds?: string[];
  refuse?: (doc: OrvyaDocumentRef) => string | null;
}

/**
 * Documentos do Orvya para anexar sem novo envio, no layout das janelas do Google Drive e do OneDrive: a busca vai a
 * `/documents`, que só devolve o que quem está na tela vê; os marcados continuam ao pesquisar de novo. Os já anexados
 * (`excludeIds`) aparecem travados, e os que não servem para quem abriu (`refuse` devolve o motivo), também.
 */
export function OrvyaDocumentPicker({ open, ...props }: Props & { open: boolean }) {
  // Montada só enquanto aberta: cada abertura começa sem marcados nem pesquisa.
  return open ? <PickerModal {...props} /> : null;
}

function PickerModal({ onClose, onPick, excludeIds = [], refuse }: Props) {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<OrvyaDocumentRef[]>([]);
  const query = useInfiniteQuery({
    queryKey: ['documents', 'picker', search],
    queryFn: ({ pageParam, signal }) =>
      api.get<{ items: OrvyaDocumentRef[]; nextCursor?: string | null }>(
        '/documents',
        { q: search || undefined, limit: 30, cursor: pageParam },
        { signal },
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    // Pode haver documento novo desde a última vez.
    gcTime: 0,
    retry: false,
  });
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];
  const toggle = (doc: OrvyaDocumentRef, on: boolean) =>
    setPicked((list) => [...list.filter((d) => d.id !== doc.id), ...(on ? [doc] : [])]);
  return (
    <Modal
      open
      onClose={onClose}
      title="Escolha os arquivos"
      size="medium"
      className={PICKER_MODAL}
      footer={
        <ModalActions
          onCancel={onClose}
          confirmLabel={pickerConfirmLabel(picked.length)}
          disabled={!picked.length}
          onConfirm={() => {
            onPick(picked);
            onClose();
          }}
        />
      }
    >
      <div className="flex flex-col gap-3">
        <SearchBox
          className="w-full"
          value={search}
          onCommit={setSearch}
          minLength={2}
          maxLength={100}
          inputLabel="Pesquisar no Orvya"
          placeholder="Pesquisar no Orvya"
        />
        <p className="m-0 text-sm">
          {search ? (
            <span className="text-muted-foreground">Resultados em todos os documentos do Orvya</span>
          ) : (
            <span className="font-medium">Documentos do Orvya</span>
          )}
        </p>
        <div className={PICKER_LIST} aria-busy={query.isFetching}>
          {query.isError ? (
            <ErrorState
              className="mx-3 w-auto"
              title="Não foi possível abrir os documentos do Orvya."
              description={errorMessage(query.error)}
              onRetry={() => void query.refetch()}
            />
          ) : query.isPending ? (
            <Spinner label="Abrindo os documentos do Orvya…" />
          ) : (
            <>
              <ul className="m-0 flex list-none flex-col p-0">
                {rows.map((d) => {
                  const name = orvyaDocumentFileName(d);
                  const attached = excludeIds.includes(d.id);
                  const refused = attached ? 'já anexado' : refuse?.(d);
                  return (
                    <li key={d.id}>
                      <label
                        className={`${PICKER_ROW} ${refused ? 'opacity-60' : 'cursor-pointer hover:bg-muted'}`}
                      >
                        <Checkbox
                          aria-label={`Selecionar ${d.description}`}
                          disabled={!!refused}
                          checked={attached || picked.some((p) => p.id === d.id)}
                          onCheckedChange={(on) => toggle(d, on === true)}
                        />
                        <FileTypeIcon fileName={name} />
                        <span className="min-w-0 flex-1">
                          <span className="block [overflow-wrap:anywhere]">{d.description}</span>
                          <span className="block text-xs [overflow-wrap:anywhere] text-muted-foreground">
                            {[name !== d.description && name, d.sizeBytes && bytes(d.sizeBytes), refused]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              {!rows.length && (
                <EmptyState
                  compact
                  hideIllustration
                  title={search ? 'Nada encontrado' : 'Nenhum documento no Orvya'}
                />
              )}
              {query.hasNextPage && (
                <div className="flex justify-center px-3 py-2">
                  <Button
                    variant="outline"
                    size="sm"
                    loading={query.isFetchingNextPage}
                    onClick={() => void query.fetchNextPage()}
                  >
                    Carregar mais
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
