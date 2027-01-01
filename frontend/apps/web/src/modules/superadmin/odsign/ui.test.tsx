import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { useOdsFilters } from './ui';

const KEYS = ['q', 'status', 'sort'] as const;
const open = (search: string) =>
  renderHook(() => ({ filters: useOdsFilters(KEYS, ['sort']), search: useLocation().search }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[`/superadmin/odsign/accounts${search}`]}>{children}</MemoryRouter>
    ),
  }).result;

afterEach(cleanup);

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
