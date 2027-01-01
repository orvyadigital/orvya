import { useSaPerms } from '../../ui';
import { useOds } from '../client';

/** Mexer no sistema do ODSign passa pela área Operações deste painel; só ver o Painel, não. */
export function useSystemAccess() {
  const { canOperations } = useSaPerms();
  const { canWrite } = useOds();
  return { canRead: canOperations, canAct: canOperations && canWrite };
}
