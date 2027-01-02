import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSourcesProvider, useToast, type FileSource, type FileSourceRequest } from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { filesGuide } from '../connections/guides';
import type { PersonalAccount } from '../connections/PersonalAccountCard';
import { usePersonalConnect } from '../connections/usePersonalConnect';
import type { DriveItem, DriveKey } from './formats';
import { useDrivePicker } from './DrivePicker';
import { DRIVE_SERVICES, type DriveService } from './services';

export type DriveSaveInput = { documentId: string } | { envelopeId: string; kind: string };
interface Saved {
  id: string;
  name: string;
  url: string | null;
  folder: string | null;
}

type ToastId = ReturnType<ReturnType<typeof useToast>['error']>;

/** O que a janela de escolha de cada serviço recebe. */
export interface PickOptions {
  title: string;
  /** Escolhe uma pasta, e não arquivos. */
  folder?: boolean;
  multiple?: boolean;
  /** Os arquivos serão trazidos: só aparecem os que servem à tela. Sem isto, a escolha é só do endereço. */
  bring?: Pick<FileSourceRequest, 'accept' | 'asPdf'>;
}

export interface Drive {
  service: DriveService;
  /** O serviço está ligado na plataforma: sem isso, nada dele aparece no app. */
  enabled: boolean;
  /** Ligado, mas a pessoa ainda não conectou a conta: aparece bloqueado, e o clique leva a conectar. */
  locked: boolean;
  /** Ainda não se sabe se está ligado. */
  loading: boolean;
  status: PersonalAccount | null;
  /** Abre a janela de conexão, em etapas. `true` quando a conta fica conectada. */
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

/** Começo das chaves de consulta de um serviço. */
export const driveKey = (service: DriveService) => ['drive', service.key];
const none = async () => undefined;
const off = (service: DriveService): Drive => ({
  service,
  enabled: false,
  locked: false,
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
});
const DriveContext = createContext<Record<DriveKey, Drive>>({
  'google-drive': off(DRIVE_SERVICES['google-drive']),
  onedrive: off(DRIVE_SERVICES.onedrive),
  dropbox: off(DRIVE_SERVICES.dropbox),
  box: off(DRIVE_SERVICES.box),
});
/** Um serviço de arquivos, ligado ou não. */
export const useDrive = (key: DriveKey) => useContext(DriveContext)[key];
/** Os serviços de arquivos ligados na plataforma. */
export function useDrives(): Drive[] {
  const drives = useContext(DriveContext);
  return useMemo(() => Object.values(drives).filter((drive) => drive.enabled), [drives]);
}

/** A conta precisa ser conectada de novo: a tela oferece isso no próprio aviso. */
export const needsConnection = (e: unknown) =>
  e instanceof ApiError && ['DRIVE_RECONNECT', 'DRIVE_NOT_CONNECTED'].includes(e.code);

/**
 * Google Drive, OneDrive, Dropbox e Box em todo o app: a conta de cada pessoa, a escolha de arquivos (nos campos de anexo, pelo
 * `FileSourcesProvider`) e o envio de documentos para lá. Fora de um escritório, não existem.
 */
export function DriveProvider({ children }: { children: ReactNode }) {
  const me = useMe();
  return me.tenant && me.sessionKind !== 'PORTAL' ? <Provider>{children}</Provider> : children;
}

type Open = (options: PickOptions) => Promise<DriveItem[]>;

function useDriveService(service: DriveService) {
  const toast = useToast();
  const qc = useQueryClient();
  const { name } = service;
  const { open, dialog: picker } = useDrivePicker(service);
  const statusKey = useMemo(() => [...driveKey(service), 'status'], [service]);
  const fetchStatus = useCallback(
    (signal?: AbortSignal) => api.get<PersonalAccount>(`${service.api}/status`, undefined, { signal }),
    [service],
  );
  const query = useQuery({
    queryKey: statusKey,
    queryFn: ({ signal }) => fetchStatus(signal),
    staleTime: 5 * 60_000,
  });
  const status = query.data ?? null;
  const loading = query.isLoading;
  const refresh = useCallback(
    () => void qc.invalidateQueries({ queryKey: driveKey(service) }),
    [qc, service],
  );
  const guide = useMemo(() => filesGuide(name, <service.Icon size={24} />, service.access), [name, service]);
  const start = useCallback(() => api.post<{ url: string }>(`${service.api}/connect`), [service]);
  const {
    connect,
    busy: connecting,
    dialog,
  } = usePersonalConnect({
    service: service.key,
    guide,
    known: !!status?.status,
    start,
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
    const pick: Open = async (options) => {
      if (!(await ensure())) return [];
      try {
        return await open(options);
      } catch (e) {
        failed(e);
        return [];
      }
    };
    return {
      service,
      enabled: !!status?.enabled,
      locked: !status?.connected,
      loading,
      status,
      connect,
      connecting,
      ensure,
      failed,
      disconnect: async () => {
        try {
          qc.setQueryData(statusKey, await api.del<PersonalAccount>(`${service.api}/connection`));
          toast.success(`${name} desconectado.`);
        } catch (e) {
          failed(e);
        }
      },
      choose: async (options) => (await pick(options))[0] ?? null,
      pickFiles: async ({ multiple, accept, asPdf }) => {
        const items = await pick({
          title: multiple ? 'Escolha os arquivos' : 'Escolha o arquivo',
          multiple,
          bring: { accept, asPdf },
        });
        if (!items.length) return [];
        const files: File[] = [];
        const id = toast.loading(`Trazendo do ${name}…`);
        try {
          for (const [i, item] of items.entries()) {
            if (items.length > 1) toast.loading(`Trazendo do ${name} (${i + 1} de ${items.length})…`, { id });
            const f = await api.file(
              `${service.api}/files/${encodeURIComponent(item.id)}`,
              { format: service.format(item, accept, asPdf) ?? 'office' },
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
        const id = toast.loading(`Salvando no ${name}…`);
        try {
          const saved = await api.post<Saved>(`${service.api}/files`, input);
          toast.success(`Salvo no ${name}.`, {
            id,
            description: saved.folder ? `Pasta ${saved.folder}` : service.home,
            ...(saved.url && {
              action: { label: 'Abrir', onClick: () => window.open(saved.url!, '_blank', 'noopener') },
            }),
          });
        } catch (e) {
          failed(e, id);
        }
      },
    };
  }, [service, name, status, statusKey, loading, connect, connecting, open, toast, qc, refresh]);
  return {
    drive,
    dialogs: (
      <>
        {dialog}
        {picker}
      </>
    ),
  };
}

function Provider({ children }: { children: ReactNode }) {
  const google = useDriveService(DRIVE_SERVICES['google-drive']);
  const onedrive = useDriveService(DRIVE_SERVICES.onedrive);
  const dropbox = useDriveService(DRIVE_SERVICES.dropbox);
  const box = useDriveService(DRIVE_SERVICES.box);

  const drives = useMemo(
    () => ({
      'google-drive': google.drive,
      onedrive: onedrive.drive,
      dropbox: dropbox.drive,
      box: box.drive,
    }),
    [google.drive, onedrive.drive, dropbox.drive, box.drive],
  );
  const sources = useMemo<FileSource[]>(
    () =>
      // Só as contas conectadas (02/01/2027, pedido do dono): as outras se conectam em Configurações › Integrações.
      Object.values(drives)
        .filter((drive) => drive.enabled && !drive.locked)
        .map(({ service: { key, name, Icon }, pickFiles }) => ({
          key,
          label: name,
          icon: <Icon />,
          pick: pickFiles,
        })),
    [drives],
  );
  return (
    <DriveContext.Provider value={drives}>
      <FileSourcesProvider value={sources}>
        {children}
        {google.dialogs}
        {onedrive.dialogs}
        {dropbox.dialogs}
        {box.dialogs}
      </FileSourcesProvider>
    </DriveContext.Provider>
  );
}
