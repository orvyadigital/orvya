import { lazy } from 'react';
import { Navigate, type RouteObject } from 'react-router-dom';

const DashboardsPage = lazy(() => import('./DashboardsPage'));

export const routes: RouteObject[] = [
  { path: 'dashboards', element: <Navigate to="/app/reports?tab=bi" replace /> },
  { path: 'dashboards/activities', element: <Navigate to="/app/reports?tab=analysis" replace /> },
  { path: 'dashboards/:tab', element: <DashboardsPage /> },
];
