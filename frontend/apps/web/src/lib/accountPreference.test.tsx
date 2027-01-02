import { act, cleanup, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DEFAULT_NAV, placeItem, resolveNav } from '@/layouts/navLayout';
import { useNavLayout } from '@/layouts/useNavLayout';
import { readPreference, useSavePreference } from './accountPreference';
import { api, ApiError } from './api';
import { ME_KEY, useMe, useMeQuery, type Me } from './auth';
import { AuthCtx } from './authContext';

const CHOICES = ['open', 'closed'] as const;
const me = (preferences: object) =>
  ({
    user: { id: 'u' },
    tenant: { id: 't' },
    sessionKind: 'APP',
    membership: null,
    impersonation: null,
    preferences,
  }) as unknown as Me;

/** O servidor: cada leitura leva o que estava salvo quando começou e só chega quando o teste a entrega. */
let saved: object;
let reads: (() => void)[];
let client: QueryClient;
beforeEach(() => {
  saved = { widgetsConfig: {}, navigation: null };
  reads = [];
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(ME_KEY, me(saved));
  vi.spyOn(api, 'get').mockImplementation((() => {
    const answer = me(saved);
    return new Promise((resolve) => reads.push(() => resolve(answer)));
  }) as typeof api.get);
  vi.spyOn(api, 'put').mockImplementation((async (_path: string, body: object) => {
    saved = { ...saved, ...body };
    return {};
  }) as typeof api.put);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});

function Session({ children }: { children: ReactNode }) {
  return <AuthCtx.Provider value={useMeQuery().data!}>{children}</AuthCtx.Provider>;
}
const open = () =>
  renderHook(() => ({ me: useMe(), save: useSavePreference(), changeNav: useNavLayout()[1] }), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <FeedbackProvider>
          <Session>{children}</Session>
        </FeedbackProvider>
      </QueryClientProvider>
    ),
  }).result;
type App = ReturnType<typeof open>['current'];
const deliver = (index: number) =>
  act(async () => {
    reads[index]!();
    await new Promise((resolve) => setTimeout(resolve, 5));
  });

it.each([
  {
    what: 'a preferência de tela',
    choose: (app: App) => app.save('card', CHOICES, 'closed'),
    kept: ({ preferences }: Me) => readPreference(preferences?.widgetsConfig, 'card', CHOICES) === 'closed',
  },
  {
    what: 'o menu',
    choose: (app: App) => void app.changeNav(placeItem(DEFAULT_NAV, 'calendar', 'hidden')),
    kept: ({ preferences }: Me) => resolveNav(preferences?.navigation).hidden.includes('calendar'),
  },
])('a leitura da conta que já estava em andamento não desfaz $what', async ({ choose, kept }) => {
  const app = open();
  // Ao voltar para a aba, a conta é lida de novo; a pessoa muda a escolha antes da resposta.
  act(() => void client.invalidateQueries({ queryKey: ME_KEY }));
  await waitFor(() => expect(reads).toHaveLength(1));
  act(() => choose(app.current));
  await waitFor(() => expect(kept(app.current.me)).toBe(true));
  await deliver(0);
  expect(kept(app.current.me)).toBe(true);
  // A leitura volta a ser feita depois do envio, já com a escolha.
  await waitFor(() => expect(reads).toHaveLength(2));
  await deliver(1);
  expect(kept(app.current.me)).toBe(true);
});

it('no acesso do suporte só para leitura, a escolha vale na tela e não é enviada', async () => {
  const support = { by: 's', mode: 'READ_ONLY', endsAt: '2027-01-02T20:00:00Z' };
  client.setQueryData(ME_KEY, { ...me(saved), impersonation: support });
  const app = open();
  act(() => app.current.save('card', CHOICES, 'closed'));
  await waitFor(() =>
    expect(readPreference(app.current.me.preferences?.widgetsConfig, 'card', CHOICES)).toBe('closed'),
  );
  expect(api.put).not.toHaveBeenCalled();
});

it('avisa quando a preferência de tela não foi salva', async () => {
  vi.spyOn(api, 'put').mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', 'Não deu para salvar.'));
  const app = open();
  act(() => app.current.save('card', CHOICES, 'closed'));
  expect(await screen.findByText('Não deu para salvar.')).toBeTruthy();
});
