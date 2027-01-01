import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { Connection, QrPairing } from './api';
import { ConnectQrModal } from './ConnectQrModal';

let client: QueryClient;
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});

const PAIRING: QrPairing = {
  id: 'p1',
  state: 'SCAN',
  qr: 'data:image/png;base64,AAAA',
  message: null,
  canRetry: false,
  connection: null,
};

function open(pairing: Partial<QrPairing> = {}) {
  const value = { ...PAIRING, ...pairing };
  const post = vi.spyOn(api, 'post').mockResolvedValue(value as never);
  vi.spyOn(api, 'get').mockResolvedValue(value as never);
  const del = vi.spyOn(api, 'del').mockResolvedValue({} as never);
  const onConnected = vi.fn();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <ConnectQrModal onClose={vi.fn()} onConnected={onConnected} />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  // A apresentação da conexão vem antes do aviso.
  expect(screen.getByText('Indicado para')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  return { post, del, onConnected };
}
const accept = () => {
  fireEvent.click(screen.getByRole('checkbox', { name: /Li e concordo/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Gerar QR Code' }));
};

it('só gera o código depois do aceite do aviso, com os grupos desligados', async () => {
  const { post } = open();
  expect(screen.getByText('Esta conexão não é oficial da Meta.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Gerar QR Code' }));
  expect(post).not.toHaveBeenCalled();
  accept();
  await screen.findByRole('img', { name: 'QR Code para conectar o WhatsApp' });
  expect(post).toHaveBeenCalledWith('/whatsapp/qr', { accepted: true, groups: false, connectionId: null });
});

it('cancelar no meio encerra o pareamento', async () => {
  const { del } = open();
  accept();
  await screen.findByRole('img', { name: 'QR Code para conectar o WhatsApp' });
  fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
  await waitFor(() => expect(del).toHaveBeenCalledWith('/whatsapp/qr/p1'));
});

it('recusa do WhatsApp mostra o motivo e não oferece outro código', async () => {
  open({ state: 'FAILED', qr: null, message: 'O WhatsApp baniu este número.' });
  accept();
  await screen.findByText('O WhatsApp baniu este número.');
  expect(screen.queryByRole('button', { name: 'Gerar outro código' })).toBeNull();
});

it('conectado, segue para as configurações do número', async () => {
  const connection = { id: 'n1', displayPhone: '+55 11 94000-0000' } as Connection;
  const { onConnected } = open({ state: 'CONNECTED', qr: null, connection });
  accept();
  fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
  expect(onConnected).toHaveBeenCalledWith(connection);
});

it('falha passageira da rede não encerra a espera; várias seguidas, sim', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    open();
    accept();
    await screen.findByRole('img', { name: 'QR Code para conectar o WhatsApp' });
    vi.spyOn(api, 'get').mockRejectedValue(new TypeError('Failed to fetch'));
    await act(() => vi.advanceTimersByTimeAsync(7000));
    expect(screen.getByRole('img', { name: 'QR Code para conectar o WhatsApp' })).toBeTruthy();
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(screen.getByText('O número não foi conectado.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Gerar outro código' })).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});
