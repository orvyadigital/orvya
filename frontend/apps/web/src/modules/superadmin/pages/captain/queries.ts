import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { changedInput } from '@/lib/forms';
import type { OfficePolicyView } from './types';

const POLICY_KEY = ['sa', 'captain', 'offices', 'policy'] as const;
const POLICY_PATH = '/superadmin/captain/offices/policy';

/** Número inteiro digitado num campo de texto; vazio vale zero. */
export const wholeNumber = (text: string) => Number(text.replace(/\D/g, '') || 0);

type Change = (policy: OfficePolicyView) => OfficePolicyView;

/**
 * Regras do Orvya IA nos escritórios, com o rascunho da tela. Configurações e App dos escritórios editam partes
 * diferentes do mesmo registro: cada uma manda ao salvar só o que a pessoa mudou nela; o resto fica como está.
 */
export function usePolicyDraft() {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: POLICY_KEY,
    queryFn: ({ signal }) => api.get<{ policy: OfficePolicyView }>(POLICY_PATH, undefined, { signal }),
  });
  // `base`: as regras de onde o rascunho partiu. É contra elas que se sabe o que a pessoa mudou.
  const [state, setState] = useState<{ base: OfficePolicyView; draft: OfficePolicyView } | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!q.data) return;
    const { policy } = q.data;
    // Uma releitura não desfaz o que a pessoa mudou e ainda não salvou.
    setState((s) =>
      !s || JSON.stringify(s.draft) === JSON.stringify(s.base) ? { base: policy, draft: policy } : s,
    );
  }, [q.data]);

  const setDraft = (change: Change) => setState((s) => s && { ...s, draft: change(s.draft) });
  /** O que chega do servidor fora da leitura (a lista de modelos) não conta como mudança da pessoa. */
  const receive = (change: Change) => setState((s) => s && { base: change(s.base), draft: change(s.draft) });
  /** De uma parte das regras, só o que a pessoa mudou. */
  const changes = <T extends object>(part: (policy: OfficePolicyView) => T): Partial<T> => {
    if (!state) return {};
    const now = part(state.draft);
    return changedInput(now, now, part(state.base));
  };

  const save = async (body: object, done: string) => {
    setSaving(true);
    try {
      const saved = await api.put<{ policy: OfficePolicyView }>(POLICY_PATH, body);
      setState({ base: saved.policy, draft: saved.policy });
      qc.setQueryData(POLICY_KEY, saved);
      void qc.invalidateQueries({ queryKey: ['sa', 'captain', 'offices', 'list'] });
      toast.success(done);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return { q, draft: state?.draft ?? null, setDraft, receive, changes, saving, save };
}
