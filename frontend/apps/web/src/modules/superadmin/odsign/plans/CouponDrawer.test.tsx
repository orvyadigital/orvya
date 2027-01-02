import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OdsProvider } from '../client';
import { CouponDrawer } from './CouponDrawer';
import type { CouponPlan, OdsCoupon } from './types';

const perms = vi.hoisted(() => ({ canWrite: true }));
vi.mock('../../ui', async (original) => ({
  ...(await original<typeof import('../../ui')>()),
  useSaPerms: () => perms,
}));
const http = vi.hoisted(() => ({ response: vi.fn() }));
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, response: http.response } };
});

const PLANS: CouponPlan[] = [
  { id: 3, name: 'Profissional', active: true, prices: { monthly: 59 } },
  { id: 7, name: 'Empresas', active: true, prices: { monthly: 199 } },
];
/** Vale para o Profissional e para um plano que já não está na lista. */
const COUPON: OdsCoupon = {
  id: 9,
  code: 'BEMVINDO10',
  discount_pct: 10,
  description: null,
  starts_at: null,
  ends_at: null,
  starts_at_local: null,
  ends_at_local: null,
  max_redemptions: null,
  plan_ids: [3, 5],
  plan_names: ['Profissional'],
  cycles: [],
  active: true,
  used: 0,
  held: 0,
  status: 'active',
};
const GONE = 'Plano excluído ou que ficou gratuito';

beforeEach(() => {
  http.response.mockReset().mockResolvedValue({
    json: () => Promise.resolve({ ok: true, message: 'Cupom atualizado.', flash: {} }),
  });
});
afterEach(cleanup);

async function open(coupon: OdsCoupon | null) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <FeedbackProvider>
          <OdsProvider
            connection={{
              state: 'on',
              url: 'https://odsign.test',
              keyId: 'k',
              person: null,
              modules: ['plans'],
              message: null,
            }}
          >
            <CouponDrawer coupon={coupon} plans={PLANS} maxPct={90} minCharge={5} onClose={() => {}} />
          </OdsProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await screen.findByRole('dialog');
}
const box = (name: string) => screen.getByRole('checkbox', { name });
async function save(button = 'Salvar') {
  fireEvent.click(screen.getByRole('button', { name: button }));
  await waitFor(() => expect(http.response).toHaveBeenCalledTimes(1));
  return http.response.mock.calls[0][2] as Record<string, unknown>;
}

it('o cupom de um plano que saiu aceita mudar o resto, e os planos dele continuam os mesmos', async () => {
  await open(COUPON);
  expect(box(GONE).getAttribute('aria-checked')).toBe('true');
  fireEvent.change(screen.getByRole('spinbutton', { name: /Limite de usos/ }), { target: { value: '50' } });
  const body = await save();
  expect(body.max_redemptions).toBe(50);
  expect(body).not.toHaveProperty('plan_ids');
  expect(body).not.toHaveProperty('cycles');
});

it('o plano que saiu pode ser desmarcado e trocado por outro', async () => {
  await open(COUPON);
  fireEvent.click(box(GONE));
  fireEvent.click(box('Empresas'));
  expect((await save()).plan_ids).toEqual([3, 7]);
});

it('o cupom novo leva os planos e os ciclos, mesmo sem nenhum marcado', async () => {
  await open(null);
  expect(screen.queryByRole('checkbox', { name: GONE })).toBeNull();
  expect(await save('Criar cupom')).toMatchObject({ plan_ids: [], cycles: [] });
});
