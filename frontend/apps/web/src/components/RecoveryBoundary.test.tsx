import { useEffect } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { PageBoundary } from './RecoveryBoundary';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const mounted = vi.fn();
function Matters() {
  useEffect(() => void mounted(), []);
  return <p>Lista de processos</p>;
}
function Broken(): never {
  throw new Error('registro com defeito');
}

it('a falha de uma página não segura as outras, e a que está aberta não é remontada', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  render(
    <MemoryRouter initialEntries={['/app/contacts/c1']}>
      <Link to="/app/matters">Processos</Link>
      <Link to="/app/matters?aba=encerrados">Encerrados</Link>
      <Link to="/app/contacts/c1">Contato</Link>
      <PageBoundary>
        <Routes>
          <Route path="/app/contacts/c1" element={<Broken />} />
          <Route path="/app/matters" element={<Matters />} />
        </Routes>
      </PageBoundary>
    </MemoryRouter>,
  );
  const failure = 'Não foi possível abrir esta área.';
  await screen.findByText(failure);
  fireEvent.click(screen.getByRole('link', { name: 'Processos' }));
  await screen.findByText('Lista de processos');
  expect(screen.queryByText(failure)).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: 'Encerrados' }));
  expect(mounted).toHaveBeenCalledTimes(1);
  // A página com defeito continua avisando, e só ela.
  fireEvent.click(screen.getByRole('link', { name: 'Contato' }));
  await screen.findByText(failure);
});
