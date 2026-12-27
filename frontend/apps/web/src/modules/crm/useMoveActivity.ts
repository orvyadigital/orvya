import { useQueryClient } from '@tanstack/react-query';
import { useConfirm, useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { useSingleFlight } from '@/lib/useSingleFlight';
import {
  completeActivity,
  useCancellationPrompt,
  useCompletionPrompt,
} from '@/modules/activities/ActivityCompletion';
import { invalidateActivities, reopenConfirm, type Activity } from '@/modules/activities/api';
import { moveInBoards, type Stage } from './api';

/**
 * Leva uma atividade a outro status, pelo quadro ou pelo painel dela. Concluir e cancelar abrem os diálogos de sempre
 * (resultado, motivo e documentos) e reabrir pede confirmação. Devolve `true` quando a atividade mudou de status.
 */
export function useMoveActivity() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const askCompletion = useCompletionPrompt();
  const askCancellation = useCancellationPrompt();
  const flight = useSingleFlight();
  const place = (id: string, to: Stage) => api.post(`/crm/activities/${id}/move`, { stageId: to.id });
  /** A atividade já foi encerrada pelo diálogo: aqui só se escolhe a coluna, e uma falha não desfaz o encerramento. */
  const placeClosed = async (id: string, to: Stage) => {
    try {
      await place(id, to);
    } catch (error) {
      toast.error(errorMessage(error));
    }
    invalidateActivities(qc);
  };

  const move = async (activity: Pick<Activity, 'id' | 'type' | 'title' | 'status'>, to: Stage) => {
    if (to.status !== activity.status && to.status === 'DONE') {
      const done = await askCompletion(activity, async (input) => {
        await completeActivity(activity.id, input);
        await placeClosed(activity.id, to);
      });
      if (done) toast.success('Atividade concluída.');
      return !!done;
    }
    if (to.status !== activity.status && to.status === 'CANCELED') {
      if (!(await askCancellation(activity))) return false;
      await placeClosed(activity.id, to);
      return true;
    }
    if (to.status !== activity.status && !(await confirm(reopenConfirm(activity)))) return false;
    try {
      await moveInBoards(qc, activity.id, to);
      await place(activity.id, to);
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      // Confirma a posição do cartão ou, na falha, devolve-o ao lugar.
      invalidateActivities(qc);
    }
  };
  return (activity: Pick<Activity, 'id' | 'type' | 'title' | 'status'>, to: Stage) =>
    flight(() => move(activity, to));
}
