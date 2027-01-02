import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { SidebarProvider } from '@orvya/ui/shadcn/sidebar';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { Me } from '@/lib/auth';
import { AuthCtx } from '@/lib/authContext';
import { AccountMenu } from './AccountMenu';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const silva = { tenantId: 't-silva', tenantName: 'Silva Advogados' };
const lima = { tenantId: 't-lima', tenantName: 'Lima Advocacia' };

/** O menu da conta aberto, com a pessoa no aplicativo do escritório Silva. */
async function openMenu(access: Pick<Me, 'memberships' | 'accesses'>) {
  const me = {
    sessionKind: 'APP',
    user: { id: 'u1', name: 'Ana Souza', email: 'ana@example.test', platformRole: 'NONE', hasPhoto: false },
    tenant: { id: silva.tenantId, name: silva.tenantName, readOnly: false },
    membership: null,
    impersonation: null,
    features: {},
    ...access,
  } as unknown as Me;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FeedbackProvider>
        <AuthCtx.Provider value={me}>
          <SidebarProvider>
            <MemoryRouter initialEntries={['/app/workspace']}>
              <Routes>
                <Route path="/app/workspace" element={<AccountMenu />} />
                <Route path="/portal" element={<p>Portal aberto</p>} />
              </Routes>
            </MemoryRouter>
          </SidebarProvider>
        </AuthCtx.Provider>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  fireEvent.keyDown(screen.getByRole('button', { name: 'Ana Souza' }), { key: 'Enter' });
  await screen.findByRole('menuitem', { name: 'Meu perfil' });
}

it('leva ao Portal do Cliente do escritório que atende a pessoa', async () => {
  const change = vi.spyOn(api, 'switchSession').mockResolvedValue(undefined);
  await openMenu({
    memberships: [{ ...silva, tenantStatus: 'ACTIVE' }],
    accesses: [
      { ...silva, portal: false },
      { ...lima, portal: true },
    ],
  });
  expect(screen.getByRole('menuitem', { name: 'Silva Advogados' }).getAttribute('aria-disabled')).toBe('true');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Portal do Cliente · Lima Advocacia' }));
  expect(await screen.findByText('Portal aberto')).toBeTruthy();
  expect(change).toHaveBeenCalledWith('/auth/switch-tenant', { tenantId: 't-lima' });
});

it('com a API anterior, troca entre os escritórios; com um só, não oferece a troca', async () => {
  await openMenu({
    memberships: [
      { ...silva, tenantStatus: 'ACTIVE' },
      { ...lima, tenantStatus: 'ACTIVE' },
    ],
  });
  expect(screen.getByRole('menuitem', { name: 'Lima Advocacia' })).toBeTruthy();
  cleanup();
  await openMenu({
    memberships: [{ ...silva, tenantStatus: 'ACTIVE' }],
    accesses: [{ ...silva, portal: false }],
  });
  expect(screen.queryByRole('menuitem', { name: 'Silva Advogados' })).toBeNull();
});
