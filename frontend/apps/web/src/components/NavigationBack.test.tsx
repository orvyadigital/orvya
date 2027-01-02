import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { NavigationBack } from './NavigationBack';

afterEach(cleanup);

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <NavigationBack />
    </MemoryRouter>,
  );

it.each([
  ['/app/contacts/c1/charges', '/app/contacts', 'Contatos'],
  ['/app/contacts/c1/edit', '/app/contacts/c1', 'Contato'],
  ['/app/contacts/merge', '/app/contacts', 'Contatos'],
  ['/app/matters/m1', '/app/matters', 'Processos'],
  ['/app/calculos/k1/memoria', '/app/calculos/k1', 'Cálculo'],
  ['/app/calculos/rgps/beneficios/b1', '/app/calculos', 'Cálculos'],
  ['/app/odsign/envelopes/e1', '/app/odsign', 'Assinatura digital'],
  ['/app/financial/accounts/a1/charge-provider', '/app/config/finance/accounts', 'Contas financeiras'],
  ['/app/lawsuit-search/new', '/app/lawsuit-search/results', 'Monitor de buscas'],
  ['/app/workspace/lists/l1', '/app/workspace/lists', 'Gerenciar listas'],
  ['/app/workspace/lists', '/app/workspace', 'Início'],
])('em %s, a seta volta para %s', (path, to, label) => {
  open(path);
  expect(screen.getByRole('link', { name: `Voltar para ${label}` }).getAttribute('href')).toBe(to);
});

it.each([
  '/app/contacts',
  '/app/profile/calendar',
  '/app/publications/settings',
  '/app/workflows/w1',
  '/app/financial/bills',
  '/app/financial/honoraries/expenses',
  '/app/lawsuit-search/results',
  '/app/config/office',
  '/app/crm/conversas/c1',
  '/app/crm/prazos',
  // Têm a própria seta, que leva a uma aba ou a um ciclo de cobrança.
  '/app/matters/m1/values',
  '/app/plan/checkout',
])('%s fica sem a seta do topo', (path) => {
  open(path);
  expect(screen.queryByRole('link')).toBeNull();
});
