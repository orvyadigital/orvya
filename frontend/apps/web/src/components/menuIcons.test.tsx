import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { Icon, ICON_PATHS, IconSetProvider } from '@orvya/ui';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem } from '@orvya/ui/shadcn/dropdown-menu';

afterEach(cleanup);

const drawing = (item: HTMLElement) => item.querySelector('path')?.getAttribute('d');

it('desenha os ícones das listas suspensas como os menus do chat do WhatsApp, e mantém as marcas', () => {
  render(
    <DropdownMenu open>
      <DropdownMenuContent>
        <DropdownMenuItem>
          <Icon name="user" /> Meu perfil
        </DropdownMenuItem>
        <DropdownMenuItem>
          <Icon name="odsign" /> Assinatura
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>,
  );
  expect(drawing(screen.getByRole('menuitem', { name: 'Meu perfil' }))).not.toBe(ICON_PATHS.user.d);
  expect(drawing(screen.getByRole('menuitem', { name: 'Assinatura' }))).toBe(ICON_PATHS.odsign.d);
});

it('respeita o desenho que a área já troca na mesma grade', () => {
  render(
    <IconSetProvider value={{ viewBox: '0 0 24 24', paths: { undo: 'M1 1h1' } }}>
      <DropdownMenu open>
        <DropdownMenuContent>
          <DropdownMenuItem>
            <Icon name="undo" /> Responder
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </IconSetProvider>,
  );
  expect(drawing(screen.getByRole('menuitem', { name: 'Responder' }))).toBe('M1 1h1');
});

it('na área com ícones próprios em tudo, as listas suspensas também os usam', () => {
  render(
    <IconSetProvider value={{ viewBox: '0 0 16 16', everywhere: true, paths: { undo: 'M1 1h1' } }}>
      <DropdownMenu open>
        <DropdownMenuContent>
          <DropdownMenuItem>
            <Icon name="undo" /> Responder
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </IconSetProvider>,
  );
  const item = screen.getByRole('menuitem', { name: 'Responder' });
  expect(drawing(item)).toBe('M1 1h1');
  expect(item.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 16 16');
});
