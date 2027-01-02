import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OdsLink, useOdsFilters } from './ui';

const auth = vi.hoisted(() => ({ areas: ['CLIENTS'] }));
vi.mock('@/lib/auth', () => ({
  useMe: () => ({ user: { id: 'u1', platformRole: 'SUPER_ADMIN', platformAreas: auth.areas } }),
}));

const KEYS = ['q', 'status', 'sort'] as const;
const open = (search: string) =>
  renderHook(() => ({ filters: useOdsFilters(KEYS, ['sort']), search: useLocation().search }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[`/superadmin/odsign/accounts${search}`]}>{children}</MemoryRouter>
    ),
  }).result;

afterEach(() => {
  cleanup();
  auth.areas = ['CLIENTS'];
});

describe('filtros das listas do ODSign', () => {
  it('leem o endereço e trocar um filtro volta à primeira página', () => {
    const result = open('?q=ana&page=3');
    expect(result.current.filters.query).toEqual({ q: 'ana', status: '', sort: '', page: 3 });
    act(() => result.current.filters.set({ status: 'active' }));
    expect(result.current.search).toBe('?q=ana&status=active');
    act(() => result.current.filters.set({ page: 2 }));
    expect(result.current.filters.page).toBe(2);
    expect(result.current.filters.values.status).toBe('active');
  });

  it('a ordem da lista não conta como filtro e fica ao limpar', () => {
    const result = open('?sort=name');
    expect(result.current.filters.active).toBe(false);
    act(() => result.current.filters.set({ q: 'ana' }));
    expect(result.current.filters.active).toBe(true);
    act(() => result.current.filters.clear());
    expect(result.current.search).toBe('?sort=name');
  });
});

describe('link que veio do ODSign', () => {
  const show = () =>
    render(
      <MemoryRouter>
        <OdsLink href="/superadmin/contas/5">Silva Contabilidade</OdsLink>
      </MemoryRouter>,
    );

  it('leva à página da conta no console', () => {
    show();
    const link = screen.getByRole('link', { name: 'Silva Contabilidade' });
    expect(link.getAttribute('href')).toBe('/superadmin/odsign/accounts/5');
  });

  it('sem a área da página de destino, fica só o nome', () => {
    auth.areas = ['BILLING'];
    show();
    expect(screen.getByText('Silva Contabilidade')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
