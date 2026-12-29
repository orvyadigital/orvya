import { lazy, Suspense } from 'react';
import type { RouteObject } from 'react-router-dom';
import { PageLoading } from '@orvya/ui';
import { CRM_PAGES } from './pages';

const CrmPage = lazy(() => import('./CrmPage'));
const ConversationsPage = lazy(() => import('../whatsapp/ConversationsPage'));

const conversations = (
  <Suspense fallback={<PageLoading />}>
    <ConversationsPage />
  </Suspense>
);

export const routes: RouteObject[] = [
  {
    path: 'crm',
    element: (
      <Suspense key="todas" fallback={<PageLoading />}>
        <CrmPage />
      </Suspense>
    ),
  },
  // A chave remonta o quadro ao trocar de tipo: o do tipo anterior não fica na tela enquanto o novo carrega.
  ...CRM_PAGES.map((page) => ({
    path: `crm/${page.slug}`,
    element: (
      <Suspense key={page.slug} fallback={<PageLoading />}>
        <CrmPage page={page} />
      </Suspense>
    ),
  })),
  { path: 'crm/conversas', element: conversations },
  { path: 'crm/conversas/:id', element: conversations },
];
