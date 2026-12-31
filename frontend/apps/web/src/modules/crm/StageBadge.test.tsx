// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { StatusLabel } from './StageBadge';

afterEach(cleanup);

it('mostra a situação com a bolinha na cor dela e o texto sem selo', () => {
  render(<StatusLabel name="Concluída" color="green" />);
  const label = screen.getByText('Concluída').parentElement!;
  expect(label.getAttribute('data-slot')).toBe('status-label');
  expect(label.querySelector('[aria-hidden]')!.className).toContain('bg-green-600');
  expect(label.className).not.toContain('bg-');
});
