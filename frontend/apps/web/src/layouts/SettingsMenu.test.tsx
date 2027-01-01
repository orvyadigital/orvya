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

it('o título abre um grupo por vez, e as partes que têm seções abrem as delas ao lado', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({} as never);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={['/app/config/office']}>
          <DropdownMenu open>
            <DropdownMenuTrigger>Configurações</DropdownMenuTrigger>
            <DropdownMenuContent>
              <SettingsMenuItems />
            </DropdownMenuContent>
          </DropdownMenu>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  // Começa pelo grupo da página aberta.
  expect(screen.getByRole('menuitem', { name: 'Conta' }).getAttribute('aria-expanded')).toBe('true');
  expect(screen.queryByRole('menuitem', { name: 'Meu perfil' })).toBeNull();
  const office = screen.getByRole('menuitem', { name: 'Escritório' });
  expect(office.getAttribute('href')).toBe('/app/config/office');
  expect(office.getAttribute('aria-current')).toBe('page');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Modelos e cadastros' }));
  expect(screen.queryByRole('menuitem', { name: 'Escritório' })).toBeNull();
  const tables = screen.getByRole('menuitem', { name: 'Tabelas' });
  expect(tables.getAttribute('aria-haspopup')).toBe('menu');
  fireEvent.click(tables);
  const deadlines = await screen.findByRole('menuitem', { name: 'Prazos' });
  expect(deadlines.getAttribute('href')).toBe('/app/config/tables/deadlines');
});
