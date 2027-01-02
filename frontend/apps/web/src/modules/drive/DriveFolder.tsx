import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Dropdown,
  Icon as AppIcon,
  LOCKED_LOOK,
  RowMenu,
  useConfirm,
  useToast,
  type MenuItem,
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { api, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { driveKey, useDrives, type Drive } from './DriveProvider';

type Target = { matterId: string } | { contactId: string } | { consultationId: string };
interface Folder {
  id: string;
  name: string;
  url: string;
}

/**
 * Pasta do processo, do contato ou do atendimento em cada serviço de arquivos: abre com um clique, e os documentos salvos
 * dali vão para ela. Sem pasta, oferece vincular uma ou criar. Só aparece a dos serviços ligados.
 */
export function DriveFolder({ target, className }: { target: Target; className?: string }) {
  const drives = useDrives();
  return (
    <div className={cn('flex flex-wrap items-center gap-x-6 gap-y-2 empty:hidden', className)}>
      {drives.map((drive) => (
        <ServiceFolder key={drive.service.key} drive={drive} target={target} />
      ))}
    </div>
  );
}

function ServiceFolder({ drive, target }: { drive: Drive; target: Target }) {
  const { name, api: base, Icon } = drive.service;
  const perms = usePerms();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const key = [...driveKey(drive.service), 'folder', target];
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api.get<{ folder: Folder | null; canEdit?: boolean }>(`${base}/folder`, target, { signal }),
  });
  const link = useMutation({
    mutationFn: (folderId: string | null) =>
      api.put<{ folder: Folder }>(`${base}/folder`, { ...target, folderId }),
    onMutate: () => toast.loading('Vinculando a pasta…'),
    onSuccess: (data, _v, id) => {
      qc.setQueryData(key, data);
      toast.success(`Pasta ${data.folder.name} vinculada.`, { id });
    },
    onError: (e, _v, id) => drive.failed(e, id),
  });
  if (!query.data) return null;
  const { folder } = query.data;
  // Vincular, trocar ou desvincular é de quem pode editar a ficha.
  const canEdit = !perms.readOnly && query.data.canEdit !== false;
  if (!folder && !canEdit) return null;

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
      message: `A pasta e os arquivos continuam no ${name}.`,
      confirmLabel: 'Desvincular',
    });
    if (!agreed) return;
    try {
      await api.del(`${base}/folder`, target);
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
    // A pasta já vinculada abre para todos; vincular uma pede a conta conectada.
    <div className={cn('flex min-w-0 items-center gap-2 text-sm', !folder && drive.locked && LOCKED_LOOK)}>
      <Icon size={18} />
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
          {canEdit && (
            <RowMenu
              label={`Opções da pasta do ${name}`}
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
              Vincular pasta do {name}
              {drive.locked && <AppIcon name="lock" size="xs" aria-label="Bloqueado" />}
            </Button>
          )}
          items={options}
        />
      )}
    </div>
  );
}
