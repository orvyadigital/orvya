import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { ViewerControls } from './ViewerControls';

afterEach(cleanup);

it('com páginas, vai de uma para a outra e para nas pontas', () => {
  const go = vi.fn();
  render(
    <FeedbackProvider>
      <ViewerControls page={{ current: 1, total: 2, go }} zoom={1} onZoom={vi.fn()} onFit={vi.fn()} />
    </FeedbackProvider>,
  );
  expect((screen.getByRole('button', { name: 'Página anterior' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Próxima página' }));
  expect(go).toHaveBeenCalledWith(2);
});

it('sem páginas (Word e imagem), mostra só o zoom', () => {
  const onZoom = vi.fn();
  const onFit = vi.fn();
  render(
    <FeedbackProvider>
      <ViewerControls zoom={3} onZoom={onZoom} onFit={onFit} fitLabel="Ajustar à tela" />
    </FeedbackProvider>,
  );
  expect(screen.queryByLabelText('Número da página')).toBeNull();
  expect((screen.getByRole('button', { name: 'Aumentar o zoom' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Diminuir o zoom' }));
  expect(onZoom).toHaveBeenCalledWith(-1);
  fireEvent.click(screen.getByRole('button', { name: 'Zoom de 300%. Ajustar à tela' }));
  expect(onFit).toHaveBeenCalled();
});
