import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Dropdown, RowMenu, useConfirm, useToast, type MenuItem } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { DriveIcon } from './DriveIcon';
import { DRIVE_KEY, useDrive } from './DriveProvider';

type Target = { matterId: string } | { contactId: string } | { consultationId: string };
interface Folder {
  id: string;
  name: string;
  url: string;
  createdByName: string | null;
  createdAt: string;
}

/**
 * Pasta do Google Drive do processo, do contato ou do atendimento: abre com um clique, e os documentos salvos dali vão
 * para ela. Sem pasta, oferece vincular uma ou criar. Não aparece com o Google Drive desligado.
 */
export function DriveFolder({ target, className }: { target: Target; className?: string }) {
  const drive = useDrive();
  const perms = usePerms();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const key = [...DRIVE_KEY, 'folder', target];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api.get<{ folder: Folder | null }>('/drive/folder', target, { signal }),
    enabled: drive.enabled,
  });
  const link = useMutation({
    mutationFn: (folderId: string | null) =>
      api.put<{ folder: Folder }>('/drive/folder', { ...target, folderId }),
    onMutate: () => toast.loading('Vinculando a pasta…'),
    onSuccess: (data, _v, id) => {
      qc.setQueryData(key, data);
      toast.success(`Pasta ${data.folder.name} vinculada.`, { id });
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  if (!drive.enabled || !query.data) return null;
  const { folder } = query.data;
  if (!folder && perms.readOnly) return null;

  const choose = async () => {
    const picked = await drive.choose({ title: 'Escolha a pasta', folder: true });
    if (picked) link.mutate(picked.id);
  };
  const create = async () => {
    if (await drive.ensure()) link.mutate(null);
  };
  const unlink = async () => {
    const agreed = await confirm({
      title: 'Desvincular a pasta?',
      message: 'A pasta e os arquivos continuam no Google Drive.',
      confirmLabel: 'Desvincular',
    });
    if (!agreed) return;
    try {
      await api.del('/drive/folder', target);
      qc.setQueryData(key, { folder: null });
      toast.success('Pasta desvinculada.');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const options: MenuItem[] = [
    { label: folder ? 'Escolher outra pasta' : 'Escolher uma pasta', onClick: () => void choose() },
    { label: folder ? 'Criar outra pasta' : 'Criar uma pasta', onClick: () => void create() },
  ];
  return (
    <div className={className}>
      <div className="flex min-w-0 items-center gap-2 text-sm">
        <DriveIcon size={18} />
        {folder ? (
          <>
            <a
              href={folder.url}
              target="_blank"
              rel="noopener noreferrer"
              className="list-title min-w-0 truncate"
            >
              {folder.name}
            </a>
            {!perms.readOnly && (
              <RowMenu
                label="Opções da pasta do Google Drive"
                items={[
                  ...options,
                  { separator: true },
                  { label: 'Desvincular', danger: true, onClick: () => void unlink() },
                ]}
              />
            )}
          </>
        ) : (
          <Dropdown
            trigger={(p) => (
              <Button {...p} variant="link" size="sm" className="h-auto px-0" loading={link.isPending}>
                Vincular pasta do Google Drive
              </Button>
            )}
            items={options}
          />
        )}
      </div>
    </div>
  );
}
