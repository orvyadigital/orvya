import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CaptainButton } from './CaptainButton';

afterEach(cleanup);

it('mostra a marca ao lado do texto e troca pelo carregamento enquanto trabalha', () => {
  const onClick = vi.fn();
  const { container, rerender } = render(<CaptainButton onClick={onClick}>Resumir processo</CaptainButton>, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
    ),
  });
  const button = screen.getByRole('button', { name: 'Resumir processo' });
  // O desenho é o dos botões do cabeçalho.
  expect(button.dataset.variant).toBe('ghost');
  expect(container.querySelector('.oia')).toBeTruthy();
  fireEvent.click(button);
  expect(onClick).toHaveBeenCalledTimes(1);

  rerender(
    <CaptainButton onClick={onClick} loading>
      Resumir processo
    </CaptainButton>,
  );
  expect(container.querySelector('.oia')).toBeNull();
  expect(screen.getByRole('button').getAttribute('aria-busy')).toBe('true');
});
