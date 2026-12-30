import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import type { OfficePolicyView } from './types';

const POLICY_KEY = ['sa', 'captain', 'offices', 'policy'] as const;
const POLICY_PATH = '/superadmin/captain/offices/policy';

/** Número inteiro digitado num campo de texto; vazio vale zero. */
export const wholeNumber = (text: string) => Number(text.replace(/\D/g, '') || 0);

/**
 * Regras do Orvya IA nos escritórios, com o rascunho da tela. Configurações e App dos escritórios editam partes
 * diferentes do mesmo registro: cada uma manda ao salvar só a sua.
 */
export function usePolicyDraft() {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: POLICY_KEY,
    queryFn: ({ signal }) => api.get<{ policy: OfficePolicyView }>(POLICY_PATH, undefined, { signal }),
  });
  const [draft, setDraft] = useState<OfficePolicyView | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (q.data) setDraft(q.data.policy);
  }, [q.data]);

  const save = async (body: object, done: string) => {
    setSaving(true);
    try {
      qc.setQueryData(POLICY_KEY, await api.put<{ policy: OfficePolicyView }>(POLICY_PATH, body));
      void qc.invalidateQueries({ queryKey: ['sa', 'captain', 'offices', 'list'] });
      toast.success(done);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return { q, draft, setDraft, saving, save };
}
