import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@orvya/ui/shadcn/dropdown-menu';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { SettingsMenuItems } from './SettingsMenu';

vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  useMe: () => ({ user: { id: 'u1', name: 'Pessoa Teste' }, features: {}, plan: null }),
  usePerms: () => ({ can: () => true, feature: () => true, planFeature: () => true, readOnly: false }),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('cada grupo abre os itens dele ao lado, as partes que têm seções abrem também as delas, e o alfinete fixa as duas', async () => {
  const toggle = vi.fn();
  vi.spyOn(api, 'get').mockResolvedValue({} as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={['/app/config/office']}>
          <DropdownMenu open>
            <DropdownMenuTrigger>Configurações</DropdownMenuTrigger>
            <DropdownMenuContent>
              <SettingsMenuItems pins={{ isPinned: (key) => key === 'config/office', toggle }} />
            </DropdownMenuContent>
          </DropdownMenu>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  // Só os grupos à vista, com o da página aberta marcado.
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'Suas preferências',
    'Conta',
    'Ferramentas',
    'Modelos e cadastros',
  ]);
  const account = screen.getByRole('menuitem', { name: 'Conta' });
  expect(account.getAttribute('data-active')).toBe('true');
  fireEvent.click(account);
  const office = await screen.findByRole('menuitem', { name: 'Escritório' });
  expect(office.getAttribute('href')).toBe('/app/config/office');
  expect(office.getAttribute('aria-current')).toBe('page');
  // Já fixado, o alfinete desafixa.
  fireEvent.click(screen.getByRole('menuitem', { name: 'Desafixar Escritório do menu' }));
  expect(toggle).toHaveBeenLastCalledWith('config/office');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Modelos e cadastros' }));
  const tables = await screen.findByRole('menuitem', { name: 'Tabelas' });
  expect(tables.getAttribute('aria-haspopup')).toBe('menu');
  fireEvent.click(tables);
  const deadlines = await screen.findByRole('menuitem', { name: 'Prazos' });
  expect(deadlines.getAttribute('href')).toBe('/app/config/tables/deadlines');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Fixar Tabelas › Prazos no menu' }));
  expect(toggle).toHaveBeenLastCalledWith('config/tables/deadlines');
});
