import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { addDaysIso, splitDateTime, todayIso } from '@/lib/format';
import type { EnvelopeItem } from '@/modules/odsign/api';

const PAGE = 100;
const MAX_PAGES = 10;

/** Domingo da semana do dia: a semana vai de domingo a sábado, como na agenda. */
export const weekStartIso = (day: string) => addDaysIso(day, -new Date(`${day}T12:00:00Z`).getUTCDay());

/**
 * Envelopes do ODSign concluídos hoje e nesta semana, pela data de conclusão. A API não tem esses contadores: a lista de
 * concluídos alterados nos últimos 7 dias cobre a semana inteira, porque a última alteração de um envelope nunca é
 * anterior à conclusão dele. A chave começa com `odsign`, então ações em lote e a sincronização atualizam o card.
 */
export function useCompletedEnvelopes(enabled: boolean) {
  return useQuery({
    queryKey: ['odsign', 'envelopes', 'completed-summary'],
    enabled,
    refetchInterval: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const today = todayIso();
      const weekStart = weekStartIso(today);
      const counts = { today: 0, week: 0 };
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const r = await api.get<{ items: EnvelopeItem[]; nextCursor: string | null }>(
          '/odsign/envelopes',
          { folder: 'completed', period: '7d', limit: PAGE, cursor },
          { signal },
        );
        for (const e of r.items) {
          if (!e.completedAt) continue;
          const day = splitDateTime(e.completedAt).date;
          if (day === today) counts.today++;
          if (day >= weekStart && day <= today) counts.week++;
        }
        if (!r.nextCursor) break;
        cursor = r.nextCursor;
      }
      return counts;
    },
  });
}
