import { createElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { searchActivity, useSearchActivity, type LawsuitSearch } from './api';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NOW = Date.parse('2026-11-12T15:00:00Z');
const search = (patch: Partial<LawsuitSearch>): LawsuitSearch => ({
  id: Math.random().toString(36),
  mode: 'CNJ',
  status: 'FOUND',
  cnjNumber: null,
  cnjFormatted: null,
  oabNumber: null,
  oabUf: null,
  court: null,
  matterId: null,
  matterTitle: null,
  result: [],
  resultCount: 1,
  createdAt: '2026-11-12T14:00:00Z',
  finishedAt: '2026-11-12T14:01:00Z',
  ...patch,
});

describe('ponto de situação do Monitor de buscas', () => {
  it('pulsa em azul enquanto houver busca em andamento', () => {
    expect(
      searchActivity(
        [search({ status: 'FAILED' }), search({ status: 'QUEUED' as LawsuitSearch['status'] })],
        NOW,
      ),
    ).toBe('running');
  });

  it('verde, amarelo ou vermelho conforme as buscas concluídas nas últimas 24 horas', () => {
    expect(searchActivity([search({ status: 'FOUND' }), search({ status: 'LINKED' })], NOW)).toBe('found');
    expect(searchActivity([search({ status: 'FOUND' }), search({ status: 'FAILED' })], NOW)).toBe('partial');
    expect(searchActivity([search({ status: 'FAILED' })], NOW)).toBe('failed');
  });

  it('some sem buscas recentes, só com nenhum processo encontrado ou só com sincronizações de monitoramento', () => {
    expect(searchActivity([], NOW)).toBeNull();
    expect(
      searchActivity([search({ status: 'FAILED', finishedAt: '2026-11-10T10:00:00Z' })], NOW),
    ).toBeNull();
    expect(searchActivity([search({ status: 'NOT_FOUND' as LawsuitSearch['status'] })], NOW)).toBeNull();
    expect(searchActivity([search({ mode: 'LINK', status: 'FAILED' })], NOW)).toBeNull();
  });

  it('pede só a situação das buscas, e não a lista com os resultados', async () => {
    const at = new Date().toISOString();
    const get = vi.spyOn(api, 'get').mockResolvedValue([
      { mode: 'CNJ', status: 'FAILED', pausedAt: null, autoImportPending: false, createdAt: at, finishedAt: at },
    ]);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(() => useSearchActivity(true), {
      wrapper: ({ children }) => createElement(QueryClientProvider, { client }, children),
    });
    await waitFor(() => expect(result.current).toBe('failed'));
    expect(get.mock.calls.map(([path]) => path)).toEqual(['/lawsuit-monitors/activity']);
    client.clear();
  });
});
