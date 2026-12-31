import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { PersonalAccount } from '@/modules/connections/PersonalAccountCard';
import { STATUS_KEY } from '../api';

export interface ChatgptModels {
  models: { id: string; name: string }[];
  model: string;
}

export const CHATGPT_PATH = '/app/integrations/chatgpt';
export const CHATGPT_KEY = ['chatgpt'] as const;
/** Abaixo da situação da IA: relida junto com ela depois de cada resposta, que pode ter sido recusada pela OpenAI. */
export const CHATGPT_STATUS_KEY = [...STATUS_KEY, 'chatgpt'] as const;
export const CHATGPT_MODELS_KEY = [...CHATGPT_KEY, 'models'] as const;

export const fetchChatgptStatus = (signal?: AbortSignal) =>
  api.get<PersonalAccount>('/chatgpt/status', undefined, { signal });

/** A conta do ChatGPT de quem está no app. */
export function useChatgptStatus(enabled = true) {
  return useQuery({
    queryKey: CHATGPT_STATUS_KEY,
    queryFn: ({ signal }) => fetchChatgptStatus(signal),
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Conectou ou desconectou: muda também quem responde no app todo (`/captain/status`). */
export function useRefreshChatgpt() {
  const qc = useQueryClient();
  return useCallback(() => {
    void qc.invalidateQueries({ queryKey: CHATGPT_KEY });
    void qc.invalidateQueries({ queryKey: STATUS_KEY });
  }, [qc]);
}
