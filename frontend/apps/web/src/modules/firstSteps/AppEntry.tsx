import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { PageLoading } from '@orvya/ui';
import { useMe } from '@/lib/auth';
import { FIRST_STEPS_PATH, useFirstStepsAvailable, useFirstStepsSummary } from './api';

/** Conta que já está com o app aberto: dentro dele, o Início abre normalmente. */
let inside: string | null = null;
const useAccount = () => {
  const me = useMe();
  return `${me.user.id}:${me.tenant?.id}`;
};

/** No AppShell: a primeira página já abriu; ao sair da conta ou trocar de escritório, a próxima volta a ser a primeira. */
export function useMarkInside() {
  const account = useAccount();
  useEffect(() => {
    inside = account;
    return () => {
      inside = null;
    };
  }, [account]);
}

/** Quem já começou não é perguntado de novo neste navegador. */
const storageKey = (account: string) => `orvya.first-steps.started.${account}`;
const readStarted = (account: string) => {
  try {
    return window.localStorage.getItem(storageKey(account)) === '1';
  } catch {
    return false;
  }
};

/**
 * Entrada do app (o Início e o endereço `/app`): quem entra ou abre o app sem ter começado nenhum dos Primeiros passos vai para
 * eles. O endereço que pede algo no Início (uma lista, uma atividade) segue como veio, e uma falha nunca segura a tela.
 */
export function AppEntry({ children }: { children: ReactNode }) {
  const account = useAccount();
  const { search } = useLocation();
  const available = useFirstStepsAvailable();
  const [ask, setAsk] = useState(() => inside !== account && !search && !readStarted(account));
  const asking = ask && available;
  const summary = useFirstStepsSummary(asking);
  const opens = summary.data?.opens;
  useEffect(() => {
    if (!asking || opens !== false) return;
    setAsk(false);
    try {
      window.localStorage.setItem(storageKey(account), '1');
    } catch {
      /* armazenamento indisponível: pergunta de novo na próxima */
    }
  }, [account, asking, opens]);
  if (asking && summary.isPending && !summary.failureCount) return <PageLoading />;
  return asking && opens ? <Navigate to={FIRST_STEPS_PATH} replace /> : children;
}
