import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useConfirm, useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { invalidateStages, type Stage } from './api';

/** Ordem e exclusão dos status, no quadro e em Configurações › Status do Kanban. */
export function useStageActions(stages: Stage[]) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const change = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done: string }) => run(),
    onSuccess: (_r, { done }) => toast.success(done),
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: () => invalidateStages(qc),
  });
  const shift = (index: number, by: -1 | 1) => {
    const ids = stages.map(({ id }) => id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    change.mutate({
      run: () => api.patch('/crm/stages/reorder', { ids }),
      done: 'Ordem dos status atualizada.',
    });
  };
  const remove = async (stage: Stage) => {
    const fallback = stages.find((other) => other.isDefault && other.status === stage.status);
    if (
      await confirm({
        title: `Deseja excluir o status “${stage.name}”?`,
        message: `As atividades dele passam para “${fallback?.name}”. Nenhuma atividade é excluída.`,
        confirmLabel: 'Excluir',
        danger: true,
      })
    )
      change.mutate({ run: () => api.del(`/crm/stages/${stage.id}`), done: 'Status excluído.' });
  };
  return { shift, remove, pending: change.isPending };
}
