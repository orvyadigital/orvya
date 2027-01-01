import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OdsNoticesBell, type OdsNotice } from './Notices';

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, get: http.get, post: http.post } };
});

const notice = (id: number, patch: Partial<OdsNotice> = {}): OdsNotice => ({
  id,
  type: 'platform.queue',
  tone: 'danger',
  title: `Aviso ${id}`,
  body: null,
  url: null,
  external: false,
  read: false,
  created_at: '2026-12-31T10:00:00Z',
  ...patch,
});
function Address() {
  const { pathname, search } = useLocation();
  return <p aria-label="Endereço">{pathname + search}</p>;
}
function open(pages: { items: OdsNotice[]; next: string | null; unread: number }[], state = 'on') {
  http.get.mockImplementation(async (path: string, query?: { cursor?: string }) => {
    if (path === '/superadmin/odsign') return { state, modules: [], url: 'https://odsign.test' };
    if (path === '/superadmin/odsign/data/avisos') return pages[query?.cursor ? Number(query.cursor) : 0];
    throw new Error(`GET inesperado: ${path}`);
  });
  http.post.mockResolvedValue({ ok: true });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/superadmin']}>
        <FeedbackProvider>
          <OdsNoticesBell />
          <Address />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const list = async (name: RegExp | string) => {
  fireEvent.click(await screen.findByRole('button', { name }));
  return within(await screen.findByRole('dialog', { name: 'Avisos do ODSign' }));
};

beforeEach(() => Object.values(http).forEach((f) => f.mockReset()));
afterEach(cleanup);

describe('sino do console', () => {
  it('só aparece com a conta do ODSign ligada', async () => {
    open([], 'sign-in');
    await waitFor(() => expect(http.get).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /Avisos/ })).toBeNull();
    expect(http.get).not.toHaveBeenCalledWith('/superadmin/odsign/data/avisos', undefined, expect.anything());
  });

  it('abrir um aviso o marca como lido e leva à página do console, não ao endereço do ODSign', async () => {
    open([{ items: [notice(1, { url: '/superadmin/sistema' }), notice(2)], next: null, unread: 2 }]);
    const dialog = await list('Avisos, 2 não lidos');
    fireEvent.click(dialog.getByText('Aviso 1'));
    expect(http.post).toHaveBeenCalledWith('/superadmin/odsign/notices/read', { ids: [1] });
    await waitFor(() =>
      expect(screen.getByLabelText('Endereço').textContent).toBe('/superadmin/odsign/system'),
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('marca todos de uma vez e busca os mais antigos', async () => {
    open([
      { items: [notice(1)], next: '1', unread: 1 },
      { items: [notice(2, { read: true })], next: null, unread: 1 },
    ]);
    const dialog = await list('Avisos, 1 não lido');
    fireEvent.click(dialog.getByRole('button', { name: 'Ver mais' }));
    expect(await dialog.findByText('Aviso 2')).toBeTruthy();
    expect(dialog.queryByRole('button', { name: 'Ver mais' })).toBeNull();
    fireEvent.click(dialog.getByRole('button', { name: 'Marcar todos como lidos' }));
    expect(http.post).toHaveBeenCalledWith('/superadmin/odsign/notices/read', {});
  });
});
