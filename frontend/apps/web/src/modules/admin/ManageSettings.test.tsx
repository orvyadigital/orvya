import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ManageSettings } from './ManageSettings';

const access = vi.hoisted(() => ({ allowed: [] as string[], off: [] as string[] }));
vi.mock('@/lib/auth', () => ({
  usePerms: () => ({
    can: (action: string) => access.allowed.includes(action),
    feature: (name: string) => !access.off.includes(name),
  }),
}));
afterEach(() => {
  cleanup();
  access.allowed = [];
  access.off = [];
});

const Address = () => {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
};
const open = (module: Parameters<typeof ManageSettings>[0]['module']) =>
  render(
    <MemoryRouter initialEntries={['/app']}>
      <ManageSettings module={module} />
      <Address />
    </MemoryRouter>,
  );

it('lista as configurações do módulo e leva à escolhida', async () => {
  access.allowed = ['admin.access'];
  open('contacts');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Gerenciar' }), { key: 'Enter' });
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Portal do cliente' }));
  expect(screen.getByText('/app/config/access?section=clients')).toBeTruthy();
});

it('com uma configuração só, o botão já a abre', () => {
  access.allowed = ['financial.access'];
  open('charges');
  fireEvent.click(screen.getByRole('button', { name: 'Gerenciar contas financeiras' }));
  expect(screen.getByText('/app/config/finance/accounts')).toBeTruthy();
});

it('some para quem não acessa nenhuma e quando o plano não tem a função', () => {
  open('matters');
  expect(screen.queryByRole('button')).toBeNull();
  cleanup();
  access.allowed = ['admin.access', 'financial.access'];
  access.off = ['financial'];
  open('financial');
  expect(screen.queryByRole('button')).toBeNull();
});
