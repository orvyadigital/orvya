import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter } from 'react-router-dom';
import { useState } from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import { ShellMenuTrigger, ShellProvider, ShellSidebar } from './ShellSidebar';
import { ShellProfileButton } from './ShellUser';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});
it('contém teclado e rolagem na gaveta de tablet e devolve o foco ao fechar', () => {
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(900);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => true,
  }));
  render(
    <MemoryRouter>
      <ShellProvider headerHeight="56px">
        <ShellMenuTrigger controls="test-navigation" />
        <ShellSidebar id="test-navigation" label="Menu de teste">
          <a href="#last">Último destino</a>
        </ShellSidebar>
        <button>Conteúdo atrás do menu</button>
      </ShellProvider>
    </MemoryRouter>,
  );
  const trigger = screen.getByRole('button', { name: 'Abrir menu' });
  act(() => trigger.focus());
  fireEvent.click(trigger);
  const last = screen.getByRole('link', { name: 'Último destino' });
  act(() => last.focus());
  fireEvent.keyDown(last, { key: 'Tab' });
  expect(document.activeElement).toBe(screen.getByRole('link', { name: 'Orvya — Início' }));
  expect(document.body.style.overflow).toBe('hidden');
  expect(screen.getByRole('dialog', { name: 'Menu de teste' }).getAttribute('aria-modal')).toBe('true');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(trigger.getAttribute('aria-expanded')).toBe('false');
  expect(document.activeElement).toBe(trigger);
  expect(document.body.style.overflow).not.toBe('hidden');
});

it('recolhe e expande no desktop e mantém o modo escolhido ao navegar', () => {
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1280);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: query === '(min-width: 1024px)',
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => true,
  }));
  render(
    <MemoryRouter>
      <ShellProvider headerHeight="56px">
        <ShellMenuTrigger controls="test-navigation" />
        <ShellSidebar id="test-navigation" label="Menu de teste">
          <Link to="/destino">Destino</Link>
        </ShellSidebar>
      </ShellProvider>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Recolher menu' }));
  expect(screen.getByRole('button', { name: 'Expandir menu' }).getAttribute('aria-expanded')).toBe('false');
  expect(document.querySelector('[data-slot="sidebar"]')?.getAttribute('data-collapsible')).toBe('icon');
  fireEvent.click(screen.getByRole('link', { name: 'Destino' }));
  expect(screen.getByRole('button', { name: 'Expandir menu' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Expandir menu' }));
  expect(screen.getByRole('button', { name: 'Recolher menu' }).getAttribute('aria-expanded')).toBe('true');
  expect(document.body.style.overflow).not.toBe('hidden');
});

it('compacta a sidebar temporariamente e restaura a preferência anterior ao sair', () => {
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: query === '(min-width: 1024px)',
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => true,
  }));
  const onCustomize = vi.fn();
  function Layout() {
    const [compact, setCompact] = useState(false);
    return (
      <ShellProvider headerHeight="56px" compact={compact}>
        <ShellSidebar
          id="test-navigation"
          label="Menu de teste"
          more={<button>Mais</button>}
          onCustomize={onCustomize}
        >
          <Link to="/destino">Destino</Link>
        </ShellSidebar>
        <button onClick={() => setCompact((value) => !value)}>Alternar CLI</button>
      </ShellProvider>
    );
  }
  render(
    <MemoryRouter>
      <Layout />
    </MemoryRouter>,
  );
  expect(screen.getByRole('button', { name: 'Recolher menu' })).toBeTruthy();
  // O "Mais" e o lápis ficam no fim do menu, fora da lista que rola.
  const list = document.querySelector('[data-slot="sidebar-content"]')!;
  expect(list.contains(screen.getByRole('link', { name: 'Destino' }))).toBe(true);
  expect(list.contains(screen.getByRole('button', { name: 'Mais' }))).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Personalizar menu' }));
  expect(onCustomize).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Alternar CLI' }));
  expect(document.querySelector('[data-slot="sidebar"]')?.getAttribute('data-collapsible')).toBe('icon');
  fireEvent.click(screen.getByRole('button', { name: 'Alternar CLI' }));
  expect(screen.getByRole('button', { name: 'Recolher menu' })).toBeTruthy();
});

it('o botão da pessoa é o mesmo nos shells: nome acessível do conteúdo, ícone e menu', () => {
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
  // Com `showName` (escritório, Super Admin e Portal): o nome visível ao lado do ícone (só no celular ele fica para leitores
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

it('no desktop, recolhe e expande pelo fim do próprio menu e lembra o menu recuado ao recarregar', () => {
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: query === '(min-width: 1024px)',
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => true,
  }));
  const shell = () => (
    <MemoryRouter>
      <ShellProvider headerHeight="56px">
        <ShellMenuTrigger controls="test-navigation" />
        <ShellSidebar id="test-navigation" label="Menu de teste">
          <Link to="/destino">Destino</Link>
        </ShellSidebar>
      </ShellProvider>
    </MemoryRouter>
  );
  const { unmount } = render(shell());
  // O botão do cabeçalho é só da gaveta (tablet e celular): no desktop há um único controle, no fim do menu.
  expect(screen.queryByRole('button', { name: 'Abrir menu' })).toBeNull();
  const navigation = screen.getByRole('navigation', { name: 'Menu de teste' });
  const collapse = screen.getByRole('button', { name: 'Recolher menu' });
  expect(collapse.querySelector('[data-symbol="sidebar"]')).toBeTruthy();
  fireEvent.click(collapse);
  const expand = screen.getByRole('button', { name: 'Expandir menu' });
  expect(expand.querySelector('[data-symbol="sidebar"]')).toBeTruthy();
  expect(navigation.contains(expand)).toBe(true);
  unmount();
  render(shell());
  expect(document.querySelector('[data-slot="sidebar"]')?.getAttribute('data-collapsible')).toBe('icon');
  fireEvent.click(screen.getByRole('button', { name: 'Expandir menu' }));
  cleanup();
  render(shell());
  expect(screen.getByRole('button', { name: 'Recolher menu' })).toBeTruthy();
});
