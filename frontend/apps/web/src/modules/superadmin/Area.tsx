import { useRoutes } from 'react-router-dom';
import { SuperAdminShell } from '@/layouts/SuperAdminShell';
import { routes } from './routes';

/**
 * Console Admin inteiro, carregado sob demanda: o shell, o menu e as rotas ficam fora do pacote principal e vão para
 * `assets/sa/` no build (ver `vite.config.ts`). Assim o app e o portal não carregam as telas internas. Os arquivos são
 * estáticos como os demais, sem dado nem credencial: quem confere o acesso é a API, a cada pedido.
 */
export default function SuperadminArea() {
  return useRoutes([{ element: <SuperAdminShell />, children: routes }]);
}
