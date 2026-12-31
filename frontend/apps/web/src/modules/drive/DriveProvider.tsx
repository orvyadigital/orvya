import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSourcesProvider, useToast, type FileSource, type FileSourceRequest } from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import type { PersonalAccount } from '../connections/PersonalAccountCard';
import { usePersonalConnect } from '../connections/usePersonalConnect';
import { DriveIcon } from './DriveIcon';
import { formatOf, pickerMimeTypes } from './formats';
import { openDrivePicker, type DriveItem, type PickerSession } from './picker';

export type DriveSaveInput = { documentId: string } | { envelopeId: string; kind: string };
interface Saved {
  id: string;
  name: string;
  url: string | null;
  folder: string | null;
}

type ToastId = ReturnType<ReturnType<typeof useToast>['error']>;

interface Drive {
  /** O Google Drive está ligado na plataforma: sem isso, nada dele aparece no app. */
  enabled: boolean;
  /** Ainda não se sabe se está ligado. */
  loading: boolean;
  status: PersonalAccount | null;
  /** Conecta a conta da pessoa. Chame no clique. */
  connect: () => Promise<boolean>;
  connecting: boolean;
  disconnect: () => Promise<void>;
  /** Escolhe itens sem trazê-los (link ou pasta). Conecta antes, se preciso. */
  choose: (options: { title: string; folder?: boolean }) => Promise<DriveItem | null>;
  /** Escolhe e traz os arquivos, como se viessem do computador. */
  pickFiles: (request: FileSourceRequest) => Promise<File[]>;
  save: (input: DriveSaveInput) => Promise<void>;
  /** Garante a conta conectada antes de uma ação. */
  ensure: () => Promise<boolean>;
  /** Avisa que uma ação falhou (no aviso `id`, se já houver um) e oferece conectar de novo quando é esse o motivo. */
  failed: (e: unknown, id?: ToastId) => void;
}

export const DRIVE_KEY = ['drive'];
const STATUS_KEY = [...DRIVE_KEY, 'status'];
const none = async () => undefined;
const OFF: Drive = {
  enabled: false,
  loading: false,
  status: null,
  connect: async () => false,
  connecting: false,
  disconnect: none,
  choose: async () => null,
  pickFiles: async () => [],
  save: none,
  ensure: async () => false,
  failed: () => undefined,
};
const DriveContext = createContext<Drive>(OFF);
export const useDrive = () => useContext(DriveContext);

const fetchStatus = (signal?: AbortSignal) =>
  api.get<PersonalAccount>('/drive/status', undefined, { signal });
const startConnection = () => api.post<{ url: string }>('/drive/connect');
/** A conta precisa ser conectada de novo: a tela oferece isso no próprio aviso. */
const needsConnection = (e: unknown) =>
  e instanceof ApiError && ['DRIVE_RECONNECT', 'DRIVE_NOT_CONNECTED'].includes(e.code);

/**
 * Google Drive em todo o app: a conta de cada pessoa, a escolha de arquivos (nos campos de anexo, pelo
 * `FileSourcesProvider`) e o envio de documentos para lá. Fora de um escritório, não existe.
 */
export function DriveProvider({ children }: { children: ReactNode }) {
  const me = useMe();
  return me.tenant && me.sessionKind !== 'PORTAL' ? <Provider>{children}</Provider> : children;
}

function Provider({ children }: { children: ReactNode }) {
  const toast = useToast();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: STATUS_KEY,
    queryFn: ({ signal }) => fetchStatus(signal),
    staleTime: 5 * 60_000,
  });
  const status = query.data ?? null;
  const loading = query.isLoading;
  const refresh = useCallback(() => void qc.invalidateQueries({ queryKey: DRIVE_KEY }), [qc]);
  const {
    connect,
    busy: connecting,
    dialog,
  } = usePersonalConnect({
    service: 'google-drive',
    name: 'Google Drive',
    start: startConnection,
    check: async () => (await fetchStatus()).connected,
    onConnected: refresh,
  });

  const drive = useMemo<Drive>(() => {
    const ensure = async () => status?.connected || (await connect());
    const failed: Drive['failed'] = (e, id) => {
      if (needsConnection(e)) refresh();
      toast.error(errorMessage(e), {
        id,
        ...(needsConnection(e) && { action: { label: 'Conectar', onClick: () => void connect() } }),
      });
    };
    const open = async (options: Parameters<typeof openDrivePicker>[1]) => {
      if (!(await ensure())) return [];
      try {
        return await openDrivePicker(await api.post<PickerSession>('/drive/picker'), options);
      } catch (e) {
        failed(e);
        return [];
      }
    };
    return {
      enabled: !!status?.enabled,
      loading,
      status,
      connect,
      connecting,
      ensure,
      failed,
      disconnect: async () => {
        try {
          qc.setQueryData(STATUS_KEY, await api.del<PersonalAccount>('/drive/connection'));
          toast.success('Google Drive desconectado.');
        } catch (e) {
          failed(e);
        }
      },
      choose: async (options) => (await open(options))[0] ?? null,
      pickFiles: async ({ multiple, accept, asPdf }) => {
        const items = await open({
          title: multiple ? 'Escolha os arquivos' : 'Escolha o arquivo',
          multiple,
          mimeTypes: pickerMimeTypes(accept),
        });
        if (!items.length) return [];
        const files: File[] = [];
        const id = toast.loading('Trazendo do Google Drive…');
        try {
          for (const [i, item] of items.entries()) {
            if (items.length > 1)
              toast.loading(`Trazendo do Google Drive (${i + 1} de ${items.length})…`, { id });
            const f = await api.file(
              `/drive/files/${encodeURIComponent(item.id)}`,
              { format: formatOf(item.mimeType, accept, asPdf) },
              item.name,
            );
            files.push(new File([f.blob], f.name, { type: f.blob.type || f.type || '' }));
          }
          toast.dismiss(id);
        } catch (e) {
          // O que já veio continua valendo.
          failed(e, id);
        }
        return files;
      },
      save: async (input) => {
        if (!(await ensure())) return;
        const id = toast.loading('Salvando no Google Drive…');
        try {
          const saved = await api.post<Saved>('/drive/files', input);
          toast.success('Salvo no Google Drive.', {
            id,
            description: saved.folder ? `Pasta ${saved.folder}` : 'Em Meu Drive',
            ...(saved.url && {
              action: { label: 'Abrir', onClick: () => window.open(saved.url!, '_blank', 'noopener') },
            }),
          });
        } catch (e) {
          failed(e, id);
        }
      },
    };
  }, [status, loading, connect, connecting, toast, qc, refresh]);

  const sources = useMemo<FileSource[]>(
    () =>
      drive.enabled
        ? [
            {
              key: 'google-drive',
              label: 'Escolher no Google Drive',
              icon: <DriveIcon />,
              pick: drive.pickFiles,
            },
          ]
        : [],
    [drive.enabled, drive.pickFiles],
  );
  return (
    <DriveContext.Provider value={drive}>
      <FileSourcesProvider value={sources}>
        {children}
        {dialog}
      </FileSourcesProvider>
    </DriveContext.Provider>
  );
}
