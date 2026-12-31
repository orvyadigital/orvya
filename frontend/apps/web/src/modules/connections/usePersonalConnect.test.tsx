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
  // O modal da espera esconde o resto da página da leitura de tela: o botão é achado mesmo assim.
  const button = () => screen.getByRole('button', { name: 'Conectar', hidden: true });
  fireEvent.click(button());
  expect(await screen.findByText('Conclua a conexão na janela do Google Drive')).toBeTruthy();
  fireEvent.click(button());
  await waitFor(() => expect(popup.close).toHaveBeenCalled());
  await waitFor(() =>
    expect(screen.queryByText('Conclua a conexão na janela do Google Drive')).toBeNull(),
  );
});
