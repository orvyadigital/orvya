import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Icon, ICON_PATHS } from '@orvya/ui';
import { APP_ICONS } from '@/layouts/appIcons';
import { CONSOLE_ICONS } from '@/layouts/superAdminIcons';
import { useShell, type ShellName } from '@/lib/shell';
import { ShellIcons } from './ShellIcons';

afterEach(cleanup);

function Shell({ name }: { name: ShellName }) {
  useShell(name);
  return null;
}
const drawing = () => document.querySelector('[data-symbol="users"] path')?.getAttribute('d');

it('o app usa o próprio conjunto de ícones; sem moldura, como no portal, o catálogo', () => {
  const page = (shell?: ShellName) => (
    <ShellIcons>
      <Icon name="users" />
      {shell && <Shell name={shell} />}
    </ShellIcons>
  );
  const { rerender } = render(page());
  expect(drawing()).toBe(ICON_PATHS.users.d);
  rerender(page('app'));
  expect(document.documentElement.dataset.shell).toBe('app');
  expect(drawing()).toBe(APP_ICONS.paths.users);
  expect(APP_ICONS.paths.users).not.toBe(ICON_PATHS.users.d);
  rerender(page());
  expect(document.documentElement.dataset.shell).toBeUndefined();
  expect(drawing()).toBe(ICON_PATHS.users.d);
});

it('o "+" do app é mais grosso que o do console, que não muda', () => {
  expect(APP_ICONS.paths.plus).toBeTruthy();
  expect(APP_ICONS.paths.plus).not.toBe(CONSOLE_ICONS.paths.plus);
});

it('a marca do Orvya IA segue com o símbolo dela', () => {
  expect(APP_ICONS.paths.captain).toBeUndefined();
});

it('no app os ícones são de contorno; os que já parecem regulares e o console não mudam', () => {
  for (const name of ['folder', 'bell', 'user', 'trash-alt', 'home'] as const)
    expect(APP_ICONS.paths[name], name).not.toBe(CONSOLE_ICONS.paths[name]);
  for (const name of ['angle-right', 'search', 'globe', 'inbox', 'sliders-h', 'times'] as const)
    expect(APP_ICONS.paths[name], name).toBe(CONSOLE_ICONS.paths[name]);
});

it('a Assinatura digital é a marca em contorno no app, e o console não muda', () => {
  expect(APP_ICONS.paths.odsign).toBeTruthy();
  expect(CONSOLE_ICONS.paths.odsign).toBeUndefined();
});
