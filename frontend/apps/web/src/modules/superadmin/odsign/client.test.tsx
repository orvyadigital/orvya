import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api';
import { OdsConfirmProvider, useOdsAction } from './client';

const http = vi.hoisted(() => ({ response: vi.fn(), post: vi.fn(), get: vi.fn() }));
vi.mock('@/lib/api', async (original) => {
  const real = await original<typeof import('@/lib/api')>();
  return { ...real, api: { ...real.api, response: http.response, post: http.post, get: http.get } };
});

const ok = { json: () => Promise.resolve({ ok: true, message: 'Conta excluída.', flash: {} }) };
const asks = new ApiError(423, 'ODSIGN_CONFIRM', 'Confirme que é você.', {
  confirm: { method: 'password', email: 'a***@odsign.teste', phone: null },
});
const onRefused = vi.fn();
function Page() {
  const { run, errors } = useOdsAction();
  return (
    <>
      <button onClick={() => void run('DELETE', '/contas/7', undefined, { onRefused })}>Excluir</button>
      <p>erro: {errors.name}</p>
    </>
  );
}
const open = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <FeedbackProvider>
          <OdsConfirmProvider>
            <Page />
          </OdsConfirmProvider>
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => Object.values(http).forEach((f) => f.mockReset()));
afterEach(cleanup);

describe('ações no ODSign', () => {
  it('pede a senha quando o ODSign exige e repete a ação uma vez', async () => {
    http.response.mockRejectedValueOnce(asks).mockResolvedValueOnce(ok);
    http.post.mockResolvedValue({ ok: true });
    open();
    fireEvent.click(screen.getByText('Excluir'));
    const password = await screen.findByLabelText(/senha/i, { selector: 'input' });
    expect(http.response).toHaveBeenCalledTimes(1);
    fireEvent.change(password, { target: { value: 'minha-senha' } });
    fireEvent.submit(password.closest('form') ?? password);
    await screen.findByText('Conta excluída.');
    expect(http.post).toHaveBeenCalledWith(
      '/superadmin/odsign/confirm',
      expect.objectContaining({ password: 'minha-senha' }),
    );
    expect(http.response).toHaveBeenCalledTimes(2);
  });

  it('na recusa, mostra o motivo, marca o campo e entrega o que veio junto', async () => {
    http.response.mockRejectedValue(
      new ApiError(422, 'VALIDATION_ERROR', 'Digite o nome.', {
        fieldErrors: [{ path: 'name', message: 'Nome obrigatório' }],
        flash: { relatorio: [1] },
      }),
    );
    open();
    fireEvent.click(screen.getByText('Excluir'));
    await waitFor(() => expect(screen.getByText('erro: Nome obrigatório')).toBeTruthy());
    expect(await screen.findByText('Digite o nome.')).toBeTruthy();
    expect(onRefused).toHaveBeenCalledWith({ relatorio: [1] });
    expect(http.response).toHaveBeenCalledTimes(1);
  });

  it('na recusa sem campo a corrigir, relê as páginas: uma parte pode ter sido feita', async () => {
    const reread = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    const refusal = '3 contas excluídas. 1 não foi excluída.';
    http.response.mockRejectedValue(new ApiError(422, 'VALIDATION_ERROR', refusal, { fieldErrors: [] }));
    open();
    fireEvent.click(screen.getByText('Excluir'));
    expect(await screen.findByText(refusal)).toBeTruthy();
    expect(reread).toHaveBeenCalledWith({ queryKey: ['ods', 'page'] });
    expect(http.response).toHaveBeenCalledTimes(1);
    reread.mockRestore();
  });

  it.each([
    ['o ODSign não confirma', new ApiError(502, 'UPSTREAM_ERROR', 'Sem resposta.')],
    ['a conexão cai', new TypeError('Failed to fetch')],
  ])('quando %s, relê as páginas e manda conferir antes de repetir', async (_when, error) => {
    const reread = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    http.response.mockRejectedValue(error);
    open();
    fireEvent.click(screen.getByText('Excluir'));
    expect(await screen.findByText(/Confira a situação antes de repetir\./)).toBeTruthy();
    expect(reread).toHaveBeenCalledWith({ queryKey: ['ods', 'page'] });
    expect(http.response).toHaveBeenCalledTimes(1);
    reread.mockRestore();
  });
});
