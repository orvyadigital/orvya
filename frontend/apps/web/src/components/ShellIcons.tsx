import type { ReactNode } from 'react';
import { IconBaseProvider } from '@orvya/ui';
import { APP_ICONS } from '@/layouts/appIcons';
import { useCurrentShell } from '@/lib/shell';

/**
 * Pacote de ícones do Console admin no app dos escritórios (01/01/2027, pedido do dono), por fora do roteador para valer
 * também nos avisos, nas confirmações e no visualizador de documentos. O console já põe o pacote dele por dentro; o portal
 * do cliente e as telas públicas seguem no catálogo.
 */
export function ShellIcons({ children }: { children: ReactNode }) {
  return (
    <IconBaseProvider value={useCurrentShell() === 'app' ? APP_ICONS : null}>{children}</IconBaseProvider>
  );
}
