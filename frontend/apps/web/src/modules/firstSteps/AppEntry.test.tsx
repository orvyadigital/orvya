import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppEntry, useMarkInside } from './AppEntry';

const state = vi.hoisted(() => ({
  available: true,
  summary: { isPending: false, failureCount: 0 } as {
    isPending: boolean;
    failureCount: number;
    data?: { opens: boolean };
  },
}));
vi.mock('@/lib/auth', () => ({ useMe: () => ({ user: { id: 'u1' }, tenant: { id: 't1' } }) }));
vi.mock('./api', () => ({
  FIRST_STEPS_PATH: '/app/primeiros-passos',
  useFirstStepsAvailable: () => state.available,
  useFirstStepsSummary: () => state.summary,
}));

function Inside() {
  useMarkInside();
  return null;
}
const at = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app/workspace" element={<AppEntry>Início</AppEntry>} />
        <Route path="/app/primeiros-passos" element="Página" />
      </Routes>
    </MemoryRouter>,
  );
afterEach(() => {
  cleanup();
  localStorage.clear();
  state.available = true;
  state.summary = { isPending: false, failureCount: 0 };
});

it('abre nos Primeiros passos quem não começou nenhum', () => {
  state.summary.data = { opens: true };
  at('/app/workspace');
  expect(screen.getByText('Página')).toBeTruthy();
});

it('quem já começou fica no Início e não é perguntado de novo', async () => {
  state.summary.data = { opens: false };
  at('/app/workspace');
  expect(screen.getByText('Início')).toBeTruthy();
  await waitFor(() => expect(localStorage.length).toBe(1));
  cleanup();
  state.summary.data = { opens: true };
  at('/app/workspace');
  expect(screen.getByText('Início')).toBeTruthy();
});

it('o endereço com consulta, a falha e quem não tem os passos seguem para o Início', () => {
  state.summary.data = { opens: true };
  at('/app/workspace?tab=trash');
  expect(screen.getByText('Início')).toBeTruthy();
  cleanup();
  state.summary = { isPending: true, failureCount: 1 };
  at('/app/workspace');
  expect(screen.getByText('Início')).toBeTruthy();
  cleanup();
  state.summary = { isPending: false, failureCount: 0, data: { opens: true } };
  state.available = false;
  at('/app/workspace');
  expect(screen.getByText('Início')).toBeTruthy();
});

it('dentro do app, o Início abre normalmente', () => {
  state.summary.data = { opens: true };
  render(<Inside />);
  at('/app/workspace');
  expect(screen.getByText('Início')).toBeTruthy();
});
