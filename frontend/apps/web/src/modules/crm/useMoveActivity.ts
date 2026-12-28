import { useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useConfirm, useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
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
  /** Atividades a caminho de outro status: a mesma não entra duas vezes, e as outras seguem ao mesmo tempo. */
  const moving = useRef(new Set<string>());
  const saving = useRef(0);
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
    saving.current++;
    try {
      await moveInBoards(qc, activity.id, to);
      await place(activity.id, to);
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      // Confirma a posição do cartão ou, na falha, devolve-o ao lugar. Com outro ainda sendo salvo, espera por ele: o quadro
      // lido agora o mostraria de volta na coluna antiga.
      if (--saving.current === 0) invalidateActivities(qc);
    }
  };
  return async (activity: Pick<Activity, 'id' | 'type' | 'title' | 'status'>, to: Stage) => {
    if (moving.current.has(activity.id)) return;
    moving.current.add(activity.id);
    try {
      return await move(activity, to);
    } finally {
      moving.current.delete(activity.id);
    }
  };
}
