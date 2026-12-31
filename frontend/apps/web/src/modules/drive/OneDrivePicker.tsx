import { useCallback, useEffect, useRef, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { UPLOAD_MAX_FILE_BYTES } from '@orvya/shared';
import {
  Button,
  Checkbox,
  EmptyState,
  ErrorState,
  Icon,
  Modal,
  ModalActions,
  SearchBox,
  Spinner,
} from '@orvya/ui';
import { FileTypeIcon } from '@/components/FileTypeIcon';
import { api, errorMessage } from '@/lib/api';
import { bytes } from '@/lib/format';
import { needsConnection, type PickOptions } from './DriveProvider';
import { ONEDRIVE_CONVERT_MAX_BYTES, oneDriveFormat, type DriveItem } from './formats';

interface OneDriveItem extends DriveItem {
  folder: boolean;
  size: number;
}
interface Page {
  items: OneDriveItem[];
  next: string | null;
}
interface Pending extends PickOptions {
  resolve: (items: DriveItem[]) => void;
  reject: (e: unknown) => void;
}

/**
 * Janela de escolha do OneDrive, do próprio Orvya: a da Microsoft exige permissões que, numa empresa, só o administrador
 * libera. Lista as pastas pelo servidor, sem trazer o acesso da pessoa para o navegador.
 */
export function useOneDrivePicker() {
  const [pending, setPending] = useState<Pending | null>(null);
  const current = useRef<Pending | null>(null);
  const open = useCallback(
    (options: PickOptions) =>
      new Promise<DriveItem[]>((resolve, reject) => {
        current.current?.resolve([]);
        current.current = { ...options, resolve, reject };
        setPending(current.current);
      }),
    [],
  );
  const close = useCallback((finish: (pending: Pending) => void) => {
    if (current.current) finish(current.current);
    current.current = null;
    setPending(null);
  }, []);
  // A tela saiu com a janela aberta: quem espera a escolha não fica preso.
  useEffect(() => () => current.current?.resolve([]), []);
  const dialog = pending && (
    <PickerModal
      options={pending}
      onDone={(items) => close((p) => p.resolve(items))}
      onDisconnected={(e) => close((p) => p.reject(e))}
    />
  );
  return { open, dialog };
}

/** O que impede de trazer o arquivo, dito já na lista. */
function problem(item: OneDriveItem, format: 'office' | 'pdf' | null): string | null {
  if (format === 'pdf' && item.size > ONEDRIVE_CONVERT_MAX_BYTES)
    return `Acima de ${bytes(ONEDRIVE_CONVERT_MAX_BYTES)}, a Microsoft não converte em PDF.`;
  return item.size > UPLOAD_MAX_FILE_BYTES ? `Acima de ${bytes(UPLOAD_MAX_FILE_BYTES)}.` : null;
}

const ROW =
  'flex w-full min-w-0 items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring';

function PickerModal({
  options: { title, folder: foldersOnly = false, multiple = false, bring },
  onDone,
  onDisconnected,
}: {
  options: PickOptions;
  onDone: (items: DriveItem[]) => void;
  onDisconnected: (e: unknown) => void;
}) {
  const [path, setPath] = useState<Pick<OneDriveItem, 'id' | 'name' | 'url'>[]>([]);
  const [search, setSearch] = useState('');
  // Os marcados continuam ao trocar de pasta.
  const [chosen, setChosen] = useState<OneDriveItem[]>([]);
  const here = path.at(-1);
  const where = search ? { q: search } : { folderId: here?.id ?? null };
  const query = useInfiniteQuery({
    queryKey: ['drive', 'onedrive', 'items', where],
    queryFn: ({ pageParam, signal }) =>
      api.post<Page>('/onedrive/items', pageParam ? { next: pageParam } : where, { signal }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
    // A pasta pode ter mudado no OneDrive desde a última vez.
    gcTime: 0,
    retry: false,
  });
  const lost = query.error && needsConnection(query.error) ? query.error : null;
  const disconnected = useRef(onDisconnected);
  disconnected.current = onDisconnected;
  useEffect(() => {
    if (lost) disconnected.current(lost);
  }, [lost]);

  const all = query.data?.pages.flatMap((page) => page.items) ?? [];
  const folders = all.filter((item) => item.folder);
  const files = foldersOnly
    ? []
    : all
        .filter((item) => !item.folder)
        .map((item) => {
          const format = bring ? oneDriveFormat(item, bring.accept, bring.asPdf) : 'office';
          return { item, format, blocked: bring ? problem(item, format) : null };
        })
        .filter(({ format }) => format);
  const enter = (item: OneDriveItem) => {
    // Pela pesquisa, não se sabe o caminho até a pasta: fica só ela depois do início.
    setPath(search ? [item] : [...path, item]);
    setSearch('');
  };
  const goTo = (depth: number) => {
    setPath(path.slice(0, depth));
    setSearch('');
  };
  const toggle = (item: OneDriveItem, on: boolean) =>
    setChosen((list) => [...list.filter((i) => i.id !== item.id), ...(on ? [item] : [])]);

  return (
    <Modal
      open
      onClose={() => onDone([])}
      title={title}
      size="medium"
      // Menos respiro entre o cabeçalho, a lista e o rodapé (31/12/2026, pedido do dono).
      className="[&_[data-slot=modal-body]]:py-1!"
      footer={
        foldersOnly ? (
          <ModalActions
            onCancel={() => onDone([])}
            confirmLabel="Usar esta pasta"
            disabled={!here || !!search}
            onConfirm={() => here && onDone([{ ...here, mimeType: '' }])}
          />
        ) : multiple ? (
          <ModalActions
            onCancel={() => onDone([])}
            confirmLabel={chosen.length > 1 ? `Escolher ${chosen.length} arquivos` : 'Escolher'}
            disabled={!chosen.length}
            onConfirm={() => onDone(chosen)}
          />
        ) : (
          <Button variant="cancel" onClick={() => onDone([])}>
            Cancelar
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3">
        <SearchBox
          className="w-full"
          value={search}
          onCommit={setSearch}
          minLength={2}
          maxLength={100}
          inputLabel="Pesquisar no OneDrive"
          placeholder="Pesquisar no OneDrive"
        />
        <nav aria-label="Pastas" className="flex min-w-0 flex-wrap items-center gap-1 text-sm">
          {search ? (
            <span className="text-muted-foreground">Resultados em todo o OneDrive</span>
          ) : (
            [{ id: 'root', name: 'Meus arquivos' }, ...path].map((step, depth) => (
              <span key={step.id} className="flex min-w-0 items-center gap-1">
                {depth > 0 && <Icon name="angle-right" size="sm" aria-hidden />}
                {depth === path.length ? (
                  <span aria-current="page" className="min-w-0 font-medium [overflow-wrap:anywhere]">
                    {step.name}
                  </span>
                ) : (
                  <Button variant="link" size="sm" className="h-auto min-w-0 px-0" onClick={() => goTo(depth)}>
                    {step.name}
                  </Button>
                )}
              </span>
            ))
          )}
        </nav>
        {/* Altura fixa: a janela não muda de tamanho a cada pasta. */}
        <div className="-mx-3 h-[min(22rem,45vh)] overflow-y-auto" aria-busy={query.isFetching}>
          {query.isError && !lost ? (
            <ErrorState
              className="mx-3 w-auto"
              title="Não foi possível abrir o OneDrive."
              description={errorMessage(query.error)}
              onRetry={() => void query.refetch()}
            />
          ) : query.isPending || lost ? (
            <Spinner label="Abrindo o OneDrive…" />
          ) : (
            <>
              <ul className="m-0 flex list-none flex-col p-0">
                {folders.map((item) => (
                  <li key={item.id}>
                    <button type="button" className={`${ROW} hover:bg-muted`} onClick={() => enter(item)}>
                      <Icon name="folder" size="md" aria-hidden />
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{item.name}</span>
                      <Icon name="angle-right" size="sm" aria-hidden />
                    </button>
                  </li>
                ))}
                {files.map(({ item, format, blocked }) => {
                  const text = (
                    <span className="min-w-0 flex-1">
                      <span className="block [overflow-wrap:anywhere]">{item.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {blocked ?? `${bytes(item.size)}${bring && format === 'pdf' ? ' · vem em PDF' : ''}`}
                      </span>
                    </span>
                  );
                  return (
                    <li key={item.id}>
                      {multiple ? (
                        <label
                          className={`${ROW} ${blocked ? 'opacity-60' : 'cursor-pointer hover:bg-muted'}`}
                        >
                          <Checkbox
                            aria-label={item.name}
                            disabled={!!blocked}
                            checked={chosen.some((i) => i.id === item.id)}
                            onCheckedChange={(on) => toggle(item, on === true)}
                          />
                          <FileTypeIcon fileName={item.name} />
                          {text}
                        </label>
                      ) : (
                        <button
                          type="button"
                          className={`${ROW} hover:bg-muted disabled:opacity-60 disabled:hover:bg-transparent`}
                          disabled={!!blocked}
                          onClick={() => onDone([item])}
                        >
                          <FileTypeIcon fileName={item.name} />
                          {text}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
              {!folders.length && !files.length && (
                <EmptyState
                  compact
                  hideIllustration
                  title={
                    query.hasNextPage
                      ? 'Nada que sirva até aqui'
                      : search
                        ? 'Nada encontrado'
                        : foldersOnly
                          ? 'Nenhuma pasta aqui dentro'
                          : 'Nenhum arquivo que sirva aqui'
                  }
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
