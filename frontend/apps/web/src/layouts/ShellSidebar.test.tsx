import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Link, MemoryRouter } from 'react-router-dom';
import type { ReactNode } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import { SidebarTrigger } from '@orvya/ui/shadcn/sidebar';
import { ShellProvider, ShellSidebar } from './ShellSidebar';
import { ShellProfileButton } from './ShellUser';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** Largura da janela, para o menu fixo (a partir de 768 px) ou a gaveta. */
function screenWidth(width: number) {
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(width);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: query.includes('max-width') ? width < 768 : width >= 1024,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => true,
  }));
}

function shell(props: { more?: ReactNode; account?: ReactNode } = {}) {
  return (
    <MemoryRouter>
      <ShellProvider>
        <ShellSidebar id="test-navigation" label="Menu de teste" {...props}>
          <Link to="/destino">Destino</Link>
        </ShellSidebar>
        <SidebarTrigger aria-label="Alternar" />
      </ShellProvider>
    </MemoryRouter>
  );
}
const toggle = () => fireEvent.click(screen.getByRole('button', { name: 'Alternar' }));
const collapsed = () =>
  document.querySelector('[data-slot="sidebar"]')?.getAttribute('data-collapsible') === 'icon';

it('no celular, abre numa gaveta e fecha com Esc ou ao trocar de página', () => {
  screenWidth(390);
  render(shell());
  expect(screen.queryByRole('navigation', { name: 'Menu de teste' })).toBeNull();
  toggle();
  const drawer = screen.getByRole('dialog', { name: 'Menu' });
  expect(within(drawer).getByRole('navigation', { name: 'Menu de teste' })).toBeTruthy();
  fireEvent.keyDown(drawer, { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  toggle();
  fireEvent.click(screen.getByRole('link', { name: 'Destino' }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('no computador, recolhe aos ícones, mantém a escolha ao navegar e a lembra ao recarregar', () => {
  screenWidth(1280);
  const { unmount } = render(shell());
  expect(collapsed()).toBe(false);
  toggle();
  expect(collapsed()).toBe(true);
  fireEvent.click(screen.getByRole('link', { name: 'Destino' }));
  expect(collapsed()).toBe(true);
  unmount();
  const second = render(shell());
  expect(collapsed()).toBe(true);
  toggle();
  second.unmount();
  render(shell());
  expect(collapsed()).toBe(false);
});

it('Ctrl+B recolhe o menu, menos onde a pessoa escreve ou a tela já usa o atalho', () => {
  screenWidth(1280);
  render(
    <>
      {shell()}
      <textarea aria-label="Anotação" />
      <div contentEditable suppressContentEditableWarning>
        <p>Trecho do documento</p>
      </div>
      <button onKeyDown={(event) => event.preventDefault()}>Outro uso</button>
    </>,
  );
  const shortcut = (target: Element) => fireEvent.keyDown(target, { key: 'b', ctrlKey: true });
  shortcut(screen.getByRole('textbox', { name: 'Anotação' }));
  shortcut(screen.getByText('Trecho do documento'));
  shortcut(screen.getByRole('button', { name: 'Outro uso' }));
  expect(collapsed()).toBe(false);
  shortcut(document.body);
  expect(collapsed()).toBe(true);
});

it('sem escolha guardada, abre recolhido abaixo de 1024 px', () => {
  screenWidth(900);
  render(shell());
  expect(collapsed()).toBe(true);
});

it('o "Mais" e a conta ficam fora da lista que rola', () => {
  screenWidth(1280);
  render(shell({ more: <button>Mais</button>, account: <button>Conta</button> }));
  const navigation = screen.getByRole('navigation', { name: 'Menu de teste' });
  const list = document.querySelector('[data-slot="sidebar-content"]')!;
  expect(list.contains(screen.getByRole('link', { name: 'Destino' }))).toBe(true);
  for (const name of ['Mais', 'Conta']) {
    const button = screen.getByRole('button', { name });
    expect(list.contains(button)).toBe(false);
    expect(navigation.contains(button)).toBe(true);
  }
});

it('o botão da pessoa, no cabeçalho do Portal: nome acessível do conteúdo, ícone e menu', () => {
  const view = (showName?: boolean) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <ShellProfileButton name="Maria da Silva" showName={showName} />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem>Meu perfil</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const { rerender } = render(view());
  // Sem `showName`: o rótulo só para leitores de tela; o ícone é decorativo.
  const button = screen.getByRole('button', { name: 'Maria da Silva' });
  expect(button.hasAttribute('aria-label')).toBe(false);
  expect(button.getAttribute('aria-haspopup')).toBe('menu');
  expect(button.querySelector('[data-slot="avatar"]')).toBeNull();
  expect(button.querySelector('[data-symbol="circle-user-round"]')?.getAttribute('aria-hidden')).toBe('true');
  expect(button.querySelector('.sr-only')?.textContent).toBe('Maria da Silva');
  // Com `showName` (o Portal): o nome visível ao lado do ícone (só no celular ele fica para leitores
  // de tela), com só o fundo cinza claro no hover e com o menu aberto.
  rerender(view(true));
  const label = screen.getByRole('button', { name: 'Maria da Silva' }).querySelector('span.truncate')!;
  expect(label.classList.contains('sr-only')).toBe(false);
  expect(label.classList.contains('max-md:sr-only')).toBe(true);
  expect(label.className).not.toContain('group-hover/button:text-');
  expect(screen.getByRole('button', { name: 'Maria da Silva' }).className).toContain('hover:bg-secondary!');
  fireEvent.keyDown(screen.getByRole('button', { name: 'Maria da Silva' }), { key: 'Enter' });
  expect(screen.getByRole('menuitem', { name: 'Meu perfil' })).toBeTruthy();
});

it('o botão da pessoa mostra só o primeiro nome e mantém o completo no nome acessível', () => {
  render(<ShellProfileButton name="Maria da Silva" showName />);
  const button = screen.getByRole('button', { name: 'Maria da Silva' });
  expect(button.querySelector('span.truncate')?.textContent).toBe('Maria');
});
