import { lazy } from 'react';
import type { RouteObject } from 'react-router-dom';

const CaptainChatPage = lazy(() => import('./CaptainChatPage'));

// Chat do Orvya IA ("Perguntar ao Orvya IA" do cabeçalho) — relativo a /app. Uma rota só, com a conversa opcional: ao
// criar a conversa a URL troca sem desmontar a página (a resposta continua chegando).
export const routes: RouteObject[] = [{ path: 'captain/:chatId?', element: <CaptainChatPage /> }];
