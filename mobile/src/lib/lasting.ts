import { useEffect, useState } from 'react';
import { useMe } from './auth';
import { storage } from './storage';

/**
 * Se o escritório tem um recurso que ocupa lugar na tela. Até o servidor responder, vale a última resposta dele, guardada em `key`: a barra de
 * abas não muda de tamanho, nem o botão do Orvya IA aparece depois, a cada abertura do app.
 */
export function useLasting(key: string, answered: boolean, visible: boolean): boolean {
  const office = useMe().tenant?.id ?? null;
  /** Último escritório que a tinha neste aparelho. */
  const [last] = useState(() => storage.get<string | null>(key));
  useEffect(() => {
    if (answered) storage.set(key, visible ? office : null);
  }, [key, answered, visible, office]);
  return answered ? visible : !!office && last === office;
}
