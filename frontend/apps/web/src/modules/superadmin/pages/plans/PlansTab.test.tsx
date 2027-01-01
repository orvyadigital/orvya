import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { PlansTab } from './PlansTab';

vi.mock('../../ui', async (original) => ({
  ...(await original<typeof import('../../ui')>()),
  useSaPerms: () => ({ canBilling: false, canWrite: false }),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const plan = (id: string, isActive: boolean, isPublic: boolean) => ({ id, name: id, isActive, isPublic });

describe('planos por situação', () => {
  it('cada situação mostra quantos planos tem, qualquer que seja a aberta', () => {
    vi.spyOn(api, 'get').mockResolvedValue([] as never);
    const all = [
      plan('a', true, true),
      plan('b', true, true),
      plan('c', true, false),
      plan('d', false, false),
      plan('e', false, true),
    ];
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={['/superadmin/plans?active=false']}>
          <FeedbackProvider>
            <PlansTab all={all as never} onOpen={vi.fn()} preview={false} onPreviewClose={vi.fn()} />
          </FeedbackProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const situations = within(screen.getByRole('group', { name: 'Situação' })).getAllByRole('button');
    expect(situations.map((button) => button.textContent)).toEqual([
      'Todas as situações',
      'Vendendo2',
      'Interno1',
      'Arquivado2',
    ]);
    expect(situations.map((button) => button.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'false',
      'true',
    ]);
  });
});
