import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { WaitingBadge } from './WaitingBadge';

afterEach(cleanup);

it('a espera marcada à noite diz o dia daqui, e não o seguinte', async () => {
  render(<WaitingBadge waitingOn="CLIENT" since="2026-12-11T01:00:00.000Z" />);
  const badge = screen.getByText('Aguardando o cliente').closest<HTMLElement>('[tabindex]');
  act(() => badge?.focus());
  expect((await screen.findByRole('tooltip')).textContent).toBe('Desde 10/12/2026');
});
