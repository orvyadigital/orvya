import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DropdownMenuItem } from '@orvya/ui/shadcn/dropdown-menu';
import { HoverMenu } from './HoverMenu';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// O jsdom não tem PointerEvent: o tipo do ponteiro vai num evento de mouse com o nome do de ponteiro.
const mouse = (el: Element, type: string) =>
  fireEvent(
    el,
    Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }), {
      pointerType: 'mouse',
    }),
  );
const wait = () => act(() => void vi.advanceTimersByTime(400));

it('abre ao passar o mouse, sem clique e sem tirar o foco do campo, e fecha ao sair', () => {
  render(
    <>
      <input aria-label="Mensagem" />
      <HoverMenu trigger={<button>CRM</button>}>
        <DropdownMenuItem>Tarefas</DropdownMenuItem>
      </HoverMenu>
    </>,
  );
  const field = screen.getByRole('textbox');
  act(() => field.focus());
  const button = screen.getByRole('button', { name: 'CRM' });
  mouse(button, 'pointerdown');
  expect(screen.queryByRole('menu')).toBeNull();
  mouse(button, 'pointerover');
  wait();
  expect(screen.getByRole('menuitem', { name: 'Tarefas' })).toBeTruthy();
  expect(document.activeElement).toBe(field);
  mouse(button, 'pointerdown');
  expect(screen.getByRole('menu')).toBeTruthy();
  mouse(button, 'pointerout');
  wait();
  expect(screen.queryByRole('menu')).toBeNull();
});
