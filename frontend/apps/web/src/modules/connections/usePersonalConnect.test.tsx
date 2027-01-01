import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import type { ConnectGuide } from './ConnectDialog';
import { usePersonalConnect } from './usePersonalConnect';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const start = vi.fn<() => Promise<{ url: string }>>();
const check = async () => false;
const step = { scene: null, lead: '', facts: [] };
const guide: ConnectGuide = { name: 'Google Drive', icon: null, intro: step, steps: step };

function Connect() {
  const { connect, dialog } = usePersonalConnect({
    service: 'google-drive',
    guide,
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

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const WAITING = 'Conclua a conexão na janela do Google Drive';

it('apresenta a conexão, mostra os passos e só então abre a janela do serviço', async () => {
  const popup = { close: vi.fn(), location: { href: '' } };
  const open = vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
  start.mockResolvedValueOnce({ url: 'https://accounts.google.com/teste' });
  render(
    <FeedbackProvider>
      <Connect />
    </FeedbackProvider>,
  );
  press('Conectar');
  expect(screen.getByText('Etapa 1 de 2')).toBeTruthy();
  press('Continuar');
  expect(screen.getByText('Etapa 2 de 2')).toBeTruthy();
  press('Voltar');
  expect(screen.getByText('Etapa 1 de 2')).toBeTruthy();
  press('Continuar');
  expect(open).not.toHaveBeenCalled();
  press('Continuar no Google Drive');
  expect(open).toHaveBeenCalledTimes(1);
  expect(await screen.findByText(WAITING)).toBeTruthy();
  expect(popup.location.href).toBe('https://accounts.google.com/teste');
  press('Cancelar');
  await waitFor(() => expect(screen.queryByText(WAITING)).toBeNull());
});

it('a falha ao começar fecha a janela em branco e mantém os passos na tela', async () => {
  const popup = { close: vi.fn(), location: { href: '' } };
  vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
  start.mockRejectedValueOnce(new Error('sem rede'));
  render(
    <FeedbackProvider>
      <Connect />
    </FeedbackProvider>,
  );
  press('Conectar');
  press('Continuar');
  press('Continuar no Google Drive');
  await waitFor(() => expect(popup.close).toHaveBeenCalled());
  expect(screen.queryByText(WAITING)).toBeNull();
  expect(screen.getByText('Etapa 2 de 2')).toBeTruthy();
});
