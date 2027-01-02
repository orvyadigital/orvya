import { SettingsActions } from '@/components/SettingsSection';
import { BulkTable as Table } from '@/components/BulkTable';
import { useEditorGuard } from '@/lib/useEditorGuard';
import { ErrorCard } from '@/components/ErrorCard';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Icon,
  Button,
  EmptyState,
  Field,
  CircleIconButton,
  Modal,
  MultiAutocomplete,
  TextInput,
  useConfirm,
  useToast,
  type AcOption,
  COLUMN_WIDTH,
  ModalActions,
} from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { plural } from '@/lib/format';
import { suggest } from '@/lib/lookups';

import { AddButton } from '@/components/AddButton';
interface Team {
  id: string;
  name: string;
  members: { userId: string; name: string }[];
  /** O que os membros veem por causa da equipe (só na ficha dela). */
  usage?: { restrictedMatters: number; queues: number; sharedViews: number };
}

/** O que muda ao excluir as equipes, para a confirmação: quem deixa de ver, e o quê. */
function TeamRemovalNotice({ teams }: { teams: Team[] }) {
  const sum = (key: 'restrictedMatters' | 'queues' | 'sharedViews') =>
    teams.reduce((total, team) => total + (team.usage?.[key] ?? 0), 0);
  const people = [...new Map(teams.flatMap((team) => team.members.map((m) => [m.userId, m.name]))).values()];
  const names = new Intl.ListFormat('pt-BR').format(
    people.length > 5 ? [...people.slice(0, 4), `outras ${people.length - 4} pessoas`] : people,
  );
  const matters = sum('restrictedMatters');
  const queues = sum('queues');
  const views = sum('sharedViews');
  const these = teams.length === 1 ? `à equipe ${teams[0].name}` : 'às equipes selecionadas';
  return (
    <>
      <p>Os processos deixarão de estar vinculados {these}.</p>
      {matters + queues + views > 0 && people.length > 0 && (
        <>
          <p>
            {names} {people.length === 1 ? 'deixará' : 'deixarão'} de ver o que só aparecia por causa da
            equipe:
          </p>
          <ul className="m-0 flex flex-col gap-1 pl-5">
            {matters > 0 && (
              <li>
                {plural(matters, 'processo ativo', 'processos ativos')} com acesso restrito à equipe. Só o
                responsável, quem criou e os coordenadores administradores continuam vendo.
              </li>
            )}
            {queues > 0 && (
              <li>
                {plural(
                  queues,
                  'fila de tarefas, que vira lista pessoal de quem a criou',
                  'filas de tarefas, que viram listas pessoais de quem as criou',
                )}
                .
              </li>
            )}
            {views > 0 && (
              <li>
                {plural(
                  views,
                  'visão compartilhada, que fica só com quem a criou',
                  'visões compartilhadas, que ficam só com quem as criou',
                )}
                .
              </li>
            )}
          </ul>
        </>
      )}
    </>
  );
}

/** Admin › Equipe: lista de equipes; formulário Nome* + Envolvidos*. */
export default function TeamsTab() {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [modal, setModal] = useState<Team | 'new' | null>(null);
  const q = useQuery({
    queryKey: ['office', 'teams'],
    queryFn: ({ signal }: { signal: AbortSignal }) => api.get<Team[]>('/office/teams', undefined, { signal }),
  });
  const del = useMutation({
    mutationFn: (id: string) => api.del(`/office/teams/${id}`),
    onMutate: () => toast.loading('Excluindo equipe…'),
    onSuccess: (_r, _v, toastId) => {
      toast.success('A equipe foi excluída.', { id: toastId });
      qc.invalidateQueries({ queryKey: ['office', 'teams'] });
      qc.invalidateQueries({ queryKey: ['lookups', 'teams'] });
    },
    onError: (e, _v, toastId) => toast.error(errorMessage(e), { id: toastId }),
  });
  /** Lê o que muda agora e confirma; sem a leitura, nada é excluído. */
  const confirmRemoval = async (teams: Team[]) => {
    try {
      const details = await Promise.all(teams.map((team) => api.get<Team>(`/office/teams/${team.id}`)));
      const one = teams.length === 1;
      return await confirm({
        title: one ? 'Excluir equipe' : `Excluir ${plural(teams.length, 'equipe', 'equipes')}`,
        message: <TeamRemovalNotice teams={details} />,
        confirmLabel: one ? 'Excluir' : 'Excluir equipes',
        danger: true,
      });
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    }
  };
  const removeTeam = (team: Team) => api.del(`/office/teams/${team.id}`);
  const rows = q.data ?? [];
  if (!q.isLoading && !q.isError && rows.length === 0)
    return (
      <>
        <EmptyState
          illustration="team"
          title="Nenhuma equipe cadastrada"
          description="Use equipes para restringir o acesso aos processos."
          action={
            <Button icon={<Icon name="plus" />} onClick={() => setModal('new')}>
              Adicionar equipe
            </Button>
          }
        />
        {modal && <TeamModal team={null} onClose={() => setModal(null)} />}
      </>
    );
  return (
    <>
      <SettingsActions>
        <AddButton label="Adicionar equipe" onClick={() => setModal('new')} />
      </SettingsActions>
      <Table<Team>
        onBulkComplete={() => {
          void qc.invalidateQueries({ queryKey: ['office', 'teams'] });
          void qc.invalidateQueries({ queryKey: ['lookups', 'teams'] });
        }}
        bulkActions={[
          {
            label: 'Excluir equipes',
            one: 'Excluir equipe',
            danger: true,
            confirmInPrepare: true,
            prepare: async (chosen) => ((await confirmRemoval(chosen)) ? removeTeam : null),
            run: removeTeam,
          },
        ]}
        caption="Equipes"
        rows={rows}
        loading={q.isLoading || q.isPlaceholderData}
        error={q.isError ? <ErrorCard error={q.error} onRetry={() => q.refetch()} /> : undefined}
        rowKey={(r) => r.id}
        onRowClick={(r) => setModal(r)}
        columns={[
          {
            key: 'name',
            header: 'Nome',
            width: COLUMN_WIDTH.primary,
            render: (r) => <span className="list-title">{r.name}</span>,
          },
          { key: 'members', header: 'Envolvidos', render: (r) => r.members.map((m) => m.name).join(', ') },
          {
            key: 'count',
            header: 'Pessoas',
            align: 'right',
            width: COLUMN_WIDTH.number,
            render: (r) => r.members.length,
          },
        ]}
        actions={(r) => (
          <>
            <CircleIconButton label="Editar equipe" onClick={() => setModal(r)}>
              <Icon name="edit" />
            </CircleIconButton>
            <CircleIconButton
              label="Excluir equipe"
              onClick={async () => {
                if (await confirmRemoval([r])) del.mutate(r.id);
              }}
            >
              <Icon name="trash-alt" />
            </CircleIconButton>
          </>
        )}
      />
      {modal && <TeamModal team={modal === 'new' ? null : modal} onClose={() => setModal(null)} />}
    </>
  );
}

function TeamModal({ team, onClose }: { team: Team | null; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [name, setName] = useState(team?.name ?? '');
  const [members, setMembers] = useState<AcOption[]>(
    team?.members.map((m) => ({ id: m.userId, label: m.name })) ?? [],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: async () => {
      const ids = members.map((m) => m.id);
      if (!team) return api.post('/office/teams', { name, memberIds: ids });
      // O PUT troca a equipe inteira: o que mudou aqui é aplicado à equipe como está agora, para não trazer de volta quem
      // outro administrador retirou com a janela aberta.
      const now = await api.get<Team>(`/office/teams/${team.id}`);
      const opened = team.members.map((m) => m.userId);
      const removed = opened.filter((id) => !ids.includes(id));
      const added = ids.filter((id) => !opened.includes(id));
      const kept = now.members.map((m) => m.userId).filter((id) => !removed.includes(id));
      return api.put(`/office/teams/${team.id}`, {
        name: name === team.name ? now.name : name,
        memberIds: [...new Set([...kept, ...added])],
      });
    },
    onMutate: () => toast.loading('Salvando equipe…'),
    onSuccess: (_r, _v, id) => {
      toast.success(team ? 'Equipe atualizada.' : 'Equipe adicionada.', { id });
      qc.invalidateQueries({ queryKey: ['office', 'teams'] });
      qc.invalidateQueries({ queryKey: ['lookups'] });
      editor.commit();
      onClose();
    },
    onError: (e, _v, id) => {
      if (e instanceof ApiError && e.code === 'VALIDATION_ERROR') setErrors(e.fieldErrors);
      toast.error(errorMessage(e), { id });
    },
  });
  const editor = useEditorGuard({ name, members }, save.isPending);
  const requestClose = () => editor.close(onClose);
  return (
    <Modal
      open
      onClose={requestClose}
      title={team ? 'Editar equipe' : 'Adicionar equipe'}
      footer={
        <ModalActions
          onCancel={requestClose}
          confirmLabel="Salvar"
          form="team-form"
          loading={save.isPending}
        />
      }
    >
      <form
        id="team-form"
        className="stack-sm"
        onSubmit={(event) => {
          event.preventDefault();
          if (!save.isPending) save.mutate();
        }}
      >
        <Field label="Nome" required htmlFor="t-name" error={errors.name}>
          <TextInput
            id="t-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            invalid={!!errors.name}
            placeholder="Ex.: Equipe Trabalhista"
          />
        </Field>
        <Field label="Envolvidos" required error={errors.memberIds}>
          <MultiAutocomplete
            values={members}
            onChange={setMembers}
            load={suggest('user')}
            placeholder="Adicionar pessoa"
            invalid={!!errors.memberIds}
          />
        </Field>
      </form>
    </Modal>
  );
}
