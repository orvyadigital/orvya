import { lazy, Suspense, type ReactNode } from 'react';
import type { RouteObject } from 'react-router-dom';
import { PageLoading } from '@orvya/ui';
import { AppEntry } from '@/modules/firstSteps/AppEntry';

const WorkspacePage = lazy(() => import('./WorkspacePage'));
const TaskListsPage = lazy(() => import('./TaskListsPage'));
const S = ({ children }: { children: ReactNode }) => (
  <Suspense fallback={<PageLoading />}>{children}</Suspense>
);

export const routes: RouteObject[] = [
  {
    path: 'workspace',
    element: (
      <AppEntry>
        <S>
          <WorkspacePage />
        </S>
      </AppEntry>
    ),
  },
  {
    path: 'workspace/lists',
    element: (
      <S>
        <TaskListsPage />
      </S>
    ),
  },
  {
    path: 'workspace/lists/:id',
    element: (
      <S>
        <TaskListsPage />
      </S>
    ),
  },
];
