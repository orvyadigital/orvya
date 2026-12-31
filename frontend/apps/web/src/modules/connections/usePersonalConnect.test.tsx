import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { usePersonalConnect } from './usePersonalConnect';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const start = vi.fn<() => Promise<{ url: string }>>();
const check = async () => false;

function Connect() {
  const { connect, dialog } = usePersonalConnect({
    service: 'google-drive',
    name: 'Google Drive',
    start,
    check,
    onConnected: () => undefined,
  });
  return (
    <>
      <button onClick={() => void connect()}>Conectar</button>
      {dialog}
    </>
  );
}

it('recomeçar e falhar não deixa a espera da tentativa anterior na tela', async () => {
  const popup = { close: vi.fn(), location: { href: '' } };
  vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
  start.mockResolvedValueOnce({ url: 'https://accounts.google.com/teste' });
  start.mockRejectedValueOnce(new Error('sem rede'));
  render(
    <FeedbackProvider>
      <Connect />
    </FeedbackProvider>,
  );
  // Achado antes da espera: o modal esconde o botão da leitura de tela, e ele deixa de ter nome.
  const button = screen.getByRole('button', { name: 'Conectar' });
  fireEvent.click(button);
  expect(await screen.findByText('Conclua a conexão na janela do Google Drive')).toBeTruthy();
  fireEvent.click(button);
  await waitFor(() => expect(popup.close).toHaveBeenCalled());
  await waitFor(() =>
    expect(screen.queryByText('Conclua a conexão na janela do Google Drive')).toBeNull(),
  );
});
