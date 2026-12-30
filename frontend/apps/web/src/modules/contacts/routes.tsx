import { lazy } from 'react';
import { Navigate, useParams, type RouteObject } from 'react-router-dom';
import { useContactOverview } from './useContactOverview';

const ContactsListPage = lazy(() => import('./ContactsListPage'));
const ContactFormPage = lazy(() => import('./ContactFormPage'));
const ContactDetailPage = lazy(() => import('./ContactDetailPage'));
const ContactMergePage = lazy(() => import('./ContactMergePage'));
const ContactDuplicatesPage = lazy(() => import('./ContactDuplicatesPage'));

/** A ficha abre na Visão geral; numa API anterior a ela, no Cadastro. */
function ToFirstTab() {
  const { id } = useParams();
  return <Navigate to={`/app/contacts/${id}/${useContactOverview() ? 'overview' : 'data'}`} replace />;
}

// Contatos (doc 01 §3.7) — relativo a /app.
export const routes: RouteObject[] = [
  { path: 'contacts', element: <ContactsListPage /> },
  { path: 'contacts/new', element: <ContactFormPage /> },
  { path: 'contacts/merge', element: <ContactMergePage /> },
  { path: 'contacts/duplicates', element: <ContactDuplicatesPage /> },
  { path: 'contacts/:id', element: <ToFirstTab /> },
  { path: 'contacts/:id/edit', element: <ContactFormPage key="edit" /> },
  { path: 'contacts/:id/:tab', element: <ContactDetailPage /> },
];
