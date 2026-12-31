import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import type { StepsCard } from './api';
import { FirstStepsCard } from './FirstStepsCard';

const state = vi.hoisted(() => ({
  card: null as unknown,
  user: 'u1',
  hide: vi.fn(),
  open: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ useMe: () => ({ user: { id: state.user }, tenant: { id: 't1' } }) }));
vi.mock('@orvya/ui/shadcn/sidebar', () => ({
  useSidebar: () => ({ isMobile: false, setOpenMobile: vi.fn() }),
}));
vi.mock('@/modules/drive/DriveProvider', () => ({ useDrives: () => [] }));
vi.mock('./api', () => ({
  FIRST_STEPS_PATH: '/app/primeiros-passos',
  useStepsCard: () => state.card,
  useHiddenPiece: () => [false, state.hide],
  useFirstStepsRefresh: () => undefined,
}));
vi.mock('./useOpenStep', () => ({
  useOpenStep: () => ({ short: (key: string) => `Passo ${key}`, open: state.open, connect: vi.fn() }),
}));

const some: StepsCard = {
  steps: [
    { key: 'matters', done: true },
    { key: 'cloud', done: false },
    { key: 'activity', done: false },
  ],
  done: 1,
  total: 4,
};
const all: StepsCard = { steps: [{ key: 'matters', done: true }], done: 4, total: 4 };
const ui = () => (
  <MemoryRouter>
    <TooltipProvider>
      <FirstStepsCard />
    </TooltipProvider>
  </MemoryRouter>
);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  state.hide.mockClear();
  state.open.mockClear();
});

it('risca o feito, abre a etapa pendente e se oculta no X', () => {
  state.card = some;
  render(ui());
  expect(screen.getByText('Passo matters').tagName).toBe('S');
  fireEvent.click(screen.getByRole('button', { name: 'Passo cloud' }));
  expect(state.open).toHaveBeenCalledWith('cloud');
  fireEvent.click(screen.getByRole('button', { name: 'Ocultar os primeiros passos' }));
  expect(state.hide).toHaveBeenCalledWith(true);
});

it('comemora o fim para quem o viu e guarda que não volta', () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  state.user = 'u2';
  state.card = some;
  const { rerender } = render(ui());
  state.card = all;
  rerender(ui());
  expect(screen.getByRole('link', { name: 'Tudo pronto' })).toBeTruthy();
  expect(put).toHaveBeenCalledWith('/me/preferences', {
    widgetsConfig: { home_pref_first_steps_hidden: true, home_pref_first_steps_shown: false },
  });
});

it('quem já chega com tudo feito não vê o cartão', () => {
  vi.spyOn(api, 'put').mockResolvedValue({} as never);
  state.user = 'u3';
  state.card = all;
  render(ui());
  expect(screen.queryByText('Tudo pronto')).toBeNull();
});
