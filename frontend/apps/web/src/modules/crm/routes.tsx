import { lazy, Suspense } from 'react';
import type { RouteObject } from 'react-router-dom';
import { PageLoading } from '@orvya/ui';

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
      <Suspense fallback={<PageLoading />}>
        <CrmPage />
      </Suspense>
    ),
  },
  { path: 'crm/conversas', element: conversations },
  { path: 'crm/conversas/:id', element: conversations },
];
