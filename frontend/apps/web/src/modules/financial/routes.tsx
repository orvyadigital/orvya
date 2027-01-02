import { lazy } from 'react';
import { Navigate, useLocation, useParams, type RouteObject } from 'react-router-dom';

const FinancialPage = lazy(() => import('./FinancialPage'));
const ChargeProviderPage = lazy(() => import('./charge-provider/ChargeProviderPage'));

/** Endereço antigo dos avisos de boleto pago já gravados: a fatura abre por `?bill=`. */
function BillRedirect() {
  const { billId } = useParams();
  return <Navigate to={`/app/financial/bills?bill=${billId}`} replace />;
}

/** Endereço antigo das configurações, com a seção em `?section=`: agora ficam em Configurações › Financeiro. */
function SettingsRedirect() {
  const section = new URLSearchParams(useLocation().search).get('section') ?? 'accounts';
  return <Navigate to={`/app/config/finance/${encodeURIComponent(section)}`} replace />;
}

// Financeiro (doc 01 §3.12) — relativo a /app. O credenciamento do provedor de cobrança (Asaas ou Efí) fica em
// charge-provider/**; `accounts/:id/asaas` permanece como endereço antigo.
export const routes: RouteObject[] = [
  { path: 'financial', element: <Navigate to="/app/financial/entries" replace /> },
  { path: 'financial/accounts/:id/charge-provider', element: <ChargeProviderPage /> },
  { path: 'financial/accounts/:id/asaas', element: <ChargeProviderPage /> },
  // A aba Cobranças virou o módulo próprio /app/charges; o endereço antigo continua valendo.
  { path: 'financial/charges', element: <Navigate to="/app/charges" replace /> },
  { path: 'financial/bills/:billId', element: <BillRedirect /> },
  { path: 'financial/settings', element: <SettingsRedirect /> },
  { path: 'financial/:tab/:billingTab', element: <FinancialPage /> },
  { path: 'financial/:tab', element: <FinancialPage /> },
];
