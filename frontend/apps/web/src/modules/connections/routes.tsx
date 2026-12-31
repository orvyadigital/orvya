import { lazy } from 'react';
import type { RouteObject } from 'react-router-dom';

const ConnectReturnPage = lazy(() => import('./ConnectReturnPage'));

/** Com sessão, mas fora do menu do app: a janela é pequena e fecha sozinha. Entra ao lado de /app (app/router.tsx). */
export const returnRoute: RouteObject = { path: '/app/conexao/:service', element: <ConnectReturnPage /> };
