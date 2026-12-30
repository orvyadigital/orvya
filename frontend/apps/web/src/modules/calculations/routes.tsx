import { lazy, type ReactNode } from 'react';
import { Navigate, type RouteObject } from 'react-router-dom';
import { useRgpsEnabled } from './rgps/api';

const Home = lazy(() => import('./CalculationsHome'));
const List = lazy(() => import('./CalculationsPage'));
const Saved = lazy(() => import('./SavedCalculationsPage'));
const Form = lazy(() => import('./CalculationPage'));
const Memory = lazy(() => import('./CalculationMemoryPage'));
const Benefits = lazy(() => import('./rgps/BenefitsPage'));
const Arrears = lazy(() => import('./rgps/ArrearsPage'));
const Utilities = lazy(() => import('./rgps/UtilitiesPage'));

/** Acesso aos cálculos previdenciários conforme o plano do escritório. */
function RgpsGate({ children }: { children: ReactNode }) {
  return useRgpsEnabled() ? <>{children}</> : <Navigate to="/app/calculos" replace />;
}

const gated = (page: ReactNode) => <RgpsGate>{page}</RgpsGate>;

export const routes: RouteObject[] = [
  { path: 'calculos', element: <Home /> },
  { path: 'calculos/atualizacao', element: <List /> },
  { path: 'calculos/novo', element: <Form key="new" /> },
  { path: 'calculos/meus', element: gated(<Saved />) },
  { path: 'calculos/rgps', element: <Navigate to="/app/calculos" replace /> },
  { path: 'calculos/rgps/beneficios', element: gated(<Benefits key="new" />) },
  { path: 'calculos/rgps/beneficios/:id', element: gated(<Benefits />) },
  { path: 'calculos/rgps/atrasados', element: gated(<Arrears key="new" />) },
  { path: 'calculos/rgps/atrasados/:id', element: gated(<Arrears />) },
  { path: 'calculos/rgps/utilidades', element: gated(<Utilities />) },
  { path: 'calculos/:id', element: <Form /> },
  { path: 'calculos/:id/memoria', element: <Memory /> },
];
