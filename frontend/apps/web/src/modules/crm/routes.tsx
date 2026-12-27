import { lazy, Suspense } from 'react';
import type { RouteObject } from 'react-router-dom';
import { PageLoading } from '@orvya/ui';

const CrmPage = lazy(() => import('./CrmPage'));

export const routes: RouteObject[] = [
  {
    path: 'crm',
    element: (
      <Suspense fallback={<PageLoading />}>
        <CrmPage />
      </Suspense>
    ),
  },
];
