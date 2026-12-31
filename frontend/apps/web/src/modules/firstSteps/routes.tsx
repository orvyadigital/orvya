import { lazy } from 'react';
import type { RouteObject } from 'react-router-dom';

const FirstStepsPage = lazy(() => import('./FirstStepsPage'));

export const routes: RouteObject[] = [{ path: 'primeiros-passos', element: <FirstStepsPage /> }];
