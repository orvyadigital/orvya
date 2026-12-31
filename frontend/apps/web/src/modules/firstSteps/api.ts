import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { readPreference, useSavePreference } from '@/lib/accountPreference';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { useDrives } from '@/modules/drive/DriveProvider';
import type { Step, StepGroup } from './steps';

export const FIRST_STEPS_PATH = '/app/primeiros-passos';
const KEY = ['first-steps'];

export interface StepsCard {
  steps: Step[];
  done: number;
  total: number;
}
interface Summary {
  card: StepsCard;
  /** Nenhum passo começado: o app abre na página. */
  opens: boolean;
}

/** Para a própria pessoa, num escritório que edita: fora do "acessar como" e do Portal do Cliente. */
export function useFirstStepsAvailable() {
  const me = useMe();
  return !!me.tenant && !me.tenant.readOnly && !me.impersonation && me.sessionKind !== 'PORTAL';
}

export const useFirstStepsSummary = (enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'summary'],
    queryFn: ({ signal }) => api.get<Summary>('/first-steps', undefined, { signal }),
    enabled,
  });

export const useFirstStepsPage = (enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'page'],
    queryFn: ({ signal }) =>
      api.get<{ groups: { key: StepGroup; steps: Step[] }[] }>('/first-steps/page', undefined, { signal }),
    enabled,
  });

const CHOICES = ['shown', 'hidden'] as const;
/** O que a pessoa ocultou, guardado na conta: o cartão do menu ou o bloco das nuvens no Início. */
export function useHiddenPiece(name: 'first_steps' | 'connect_cloud') {
  const hidden = readPreference(useMe().preferences?.widgetsConfig, name, CHOICES) === 'hidden';
  const save = useSavePreference();
  return [hidden, (next: boolean) => save(name, CHOICES, next ? 'hidden' : 'shown')] as const;
}

/** O cartão do menu, ou nada: ocultado, sem passos ou ainda carregando. */
export function useStepsCard(): StepsCard | null {
  const available = useFirstStepsAvailable();
  const [hidden] = useHiddenPiece('first_steps');
  const card = useFirstStepsSummary(available && !hidden).data?.card;
  return available && !hidden && card?.total ? card : null;
}

/** Cadastros que riscam um passo: a tela que grava um deles invalida a lista, e os passos são lidos de novo. */
const SOURCES = new Set([
  'matters',
  'contacts',
  'activities',
  'publications',
  'whatsapp',
  'odsign',
  'financial',
  'members',
  'office',
]);
const DEBOUNCE_MS = 600;

/** Mantém os passos em dia enquanto o cartão ou a página está à vista: cada passo se marca sozinho. */
export function useFirstStepsRefresh(active: boolean) {
  const qc = useQueryClient();
  const me = useMe();
  const { pathname } = useLocation();
  const connected = useDrives().filter((drive) => drive.status?.connected).length;
  const seen = [pathname, connected, !!me.user.phone, me.user.hasPhoto].join('|');
  const last = useRef(seen);
  useEffect(() => {
    if (!active || last.current === seen) return;
    last.current = seen;
    void qc.invalidateQueries({ queryKey: KEY });
  }, [active, qc, seen]);
  useEffect(() => {
    if (!active) return;
    let timer = 0;
    const soon = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void qc.invalidateQueries({ queryKey: KEY }), DEBOUNCE_MS);
    };
    const queries = qc.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'invalidate') return;
      if (SOURCES.has(String(event.query.queryKey[0]))) soon();
    });
    const mutations = qc.getMutationCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'success') soon();
    });
    return () => {
      window.clearTimeout(timer);
      queries();
      mutations();
    };
  }, [active, qc]);
}
