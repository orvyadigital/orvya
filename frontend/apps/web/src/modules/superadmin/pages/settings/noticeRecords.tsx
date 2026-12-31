import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Card,
  CircleIconButton,
  COLUMN_WIDTH,
  EmptyState,
  FormModal,
  Icon,
  isLocalDateTime,
  Skeleton,
  useToast,
  type Column,
} from '@orvya/ui';
import { noticeInputSchema, type NoticeInput, type PlatformNotice } from '@orvya/shared';
import { AddButton } from '@/components/AddButton';
import { BulkTable as Table } from '@/components/BulkTable';
import { api, errorMessage } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { localDateTime } from '../../format';
import { ErrorCard, useSaPerms } from '../../ui';

// Partes comuns aos Avisos (faixas) e às Novidades (cards), que ficam na mesma tabela e só diferem no `placement`.

export interface NoticeKind {
  name: string;
  plural: string;
  /** Artigo do nome, que também é a terminação dos particípios ("excluíd-o", "excluíd-a"). */
  article: 'o' | 'a';
  queryKey: readonly string[];
  /** Ausente nos Avisos: a API devolve as faixas por padrão. */
  placement?: 'CARD';
}

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

function useNoticeRefresh({ queryKey }: NoticeKind) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey });
    void qc.invalidateQueries({ queryKey: ['notices'] });
  };
}

/** Lista com adicionar, editar e excluir; `form` abre o formulário do registro (ou de um novo, sem `notice`). */
export function NoticeRecords({
  kind,
  intro,
  caption,
  main,
  summary,
  form,
}: {
  kind: NoticeKind;
  intro: string;
  caption: string;
  main: Column<PlatformNotice>;
  /** Texto que identifica o registro na confirmação de exclusão. */
  summary: (item: PlatformNotice) => string;
  form: (notice: PlatformNotice | undefined, onClose: () => void) => ReactNode;
}) {
  const { name, plural, article, queryKey, placement } = kind;
  const perms = useSaPerms();
  const toast = useToast();
  const refresh = useNoticeRefresh(kind);
  const [editing, setEditing] = useState<PlatformNotice | 'new' | null>(null);
  const [removing, setRemoving] = useState<PlatformNotice | null>(null);
  const q = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      api.get<PlatformNotice[]>('/superadmin/notices', placement && { placement }, { signal }),
    refetchInterval: 30_000,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/superadmin/notices/${id}`),
    onMutate: () => toast.loading(`Excluindo ${name}…`),
    onSuccess: (_r, _v, toastId) => {
      toast.success(`${capitalize(name)} excluíd${article}.`, { id: toastId });
      setRemoving(null);
      refresh();
    },
    onError: (error, _v, toastId) => toast.error(errorMessage(error), { id: toastId }),
  });
  const columns: Column<PlatformNotice>[] = [
    main,
    {
      key: 'status',
      header: 'Situação',
      width: COLUMN_WIDTH.status,
      render: (item) =>
        !item.enabled ? (
          <Badge status tone="danger">{`Desativad${article}`}</Badge>
        ) : Date.parse(item.expiresAt) <= Date.now() ? (
          <Badge status tone="neutral">{`Expirad${article}`}</Badge>
        ) : (
          <Badge status tone="success">{`Ativ${article}`}</Badge>
        ),
    },
    {
      key: 'expiresAt',
      header: `Válid${article} até`,
      width: COLUMN_WIDTH.date,
      render: (item) => dateTime(item.expiresAt),
    },
    {
      key: 'dismissible',
      header: 'Pode fechar',
      width: COLUMN_WIDTH.short,
      render: (item) => (item.dismissible ? 'Sim' : 'Não'),
    },
    {
      key: 'hasButton',
      header: 'Botão',
      width: COLUMN_WIDTH.short,
      render: (item) => (item.hasButton ? item.buttonText : 'Sem botão'),
    },
  ];
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-sm text-muted-foreground">{intro}</p>
        {perms.canWrite && <AddButton label={`Adicionar ${name}`} onClick={() => setEditing('new')} />}
      </div>
      {q.isError ? (
        <ErrorCard error={q.error} onRetry={q.refetch} />
      ) : !q.data ? (
        <Card>
          <Skeleton count={4} />
        </Card>
      ) : !q.data.length ? (
        <Card>
          <EmptyState
            compact
            illustration="inbox"
            title={`${article === 'a' ? 'Nenhuma' : 'Nenhum'} ${name} cadastrad${article}`}
          />
        </Card>
      ) : (
        <Table
          caption={caption}
          onBulkComplete={refresh}
          bulkActions={
            perms.canWrite
              ? [
                  {
                    label: `Excluir ${plural}`,
                    one: `Excluir ${name}`,
                    danger: true,
                    run: (row) => api.del(`/superadmin/notices/${row.id}`),
                  },
                ]
              : []
          }
          columns={columns}
          rows={q.data}
          rowKey={(item) => item.id}
          actions={
            perms.canWrite
              ? (item) => (
                  <>
                    <CircleIconButton label={`Editar ${name}`} onClick={() => setEditing(item)}>
                      <Icon name="edit" />
                    </CircleIconButton>
                    <CircleIconButton label={`Excluir ${name}`} onClick={() => setRemoving(item)}>
                      <Icon name="trash-alt" />
                    </CircleIconButton>
                  </>
                )
              : undefined
          }
        />
      )}
      {editing && form(editing === 'new' ? undefined : editing, () => setEditing(null))}
      <FormModal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={`Excluir ${name}?`}
        danger
        confirmLabel={`Excluir ${name}`}
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
      >
        <p>{`${capitalize(article)} ${name} deixará de aparecer para todos os usuários.`}</p>
        <p className="break-words text-muted-foreground">{removing && summary(removing)}</p>
      </FormModal>
    </>
  );
}

/** Rascunho, prazo, validação e gravação do formulário. `initial` só vale para um registro novo. */
export function useNoticeForm(
  kind: NoticeKind,
  notice: PlatformNotice | undefined,
  initial: () => NoticeInput,
  onClose: () => void,
) {
  const { name, article, placement } = kind;
  const toast = useToast();
  const refresh = useNoticeRefresh(kind);
  const [value, setValue] = useState<NoticeInput>(() => notice ?? initial());
  const [expires, setExpires] = useState(() => localDateTime(value.expiresAt));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (patch: Partial<NoticeInput>) => setValue((previous) => ({ ...previous, ...patch }));
  const save = useMutation({
    mutationFn: (input: NoticeInput) =>
      notice ? api.put(`/superadmin/notices/${notice.id}`, input) : api.post('/superadmin/notices', input),
    onMutate: () => toast.loading(`Salvando ${name}…`),
    onSuccess: (_r, _v, id) => {
      toast.success(`${capitalize(name)} ${notice ? 'atualizad' : 'adicionad'}${article}.`, { id });
      refresh();
      onClose();
    },
    onError: (error, _v, id) => toast.error(errorMessage(error), { id }),
  });
  const submit = () => {
    if (!isLocalDateTime(expires)) return setErrors({ expiresAt: 'Informe a data e a hora do prazo.' });
    const date = new Date(expires);
    const parsed = noticeInputSchema.safeParse({
      ...value,
      ...(placement && { placement }),
      expiresAt: Number.isFinite(date.getTime()) ? date.toISOString() : '',
    });
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message])),
      );
      return;
    }
    if (parsed.data.enabled && date.getTime() <= Date.now()) {
      const record = article === 'a' ? `uma ${name} ativa` : `um ${name} ativo`;
      setErrors({ expiresAt: `O prazo de ${record} deve estar no futuro.` });
      return;
    }
    setErrors({});
    save.mutate(parsed.data);
  };
  return { value, set, expires, setExpires, errors, setErrors, saving: save.isPending, submit };
}
