import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import OfficeTab from './OfficeTab';

vi.mock('@/lib/auth', () => ({ useRefreshMe: () => vi.fn() }));
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

function open(logo?: boolean, address: { city: string } | null = null) {
  const office = {
    id: 't1',
    name: 'Silva Advogados',
    document: null,
    oabNumber: null,
    ccm: null,
    email: null,
    phone: null,
    website: null,
    address,
    practiceAreas: [],
    ...(logo === undefined ? {} : { hasLogo: logo }),
  };
  vi.spyOn(api, 'get').mockResolvedValue(office);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>
          <OfficeTab />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return office;
}

it('com a API anterior (sem hasLogo), a linha do logotipo não aparece', async () => {
  open();
  await screen.findByDisplayValue('Silva Advogados');
  expect(screen.queryByText('Logotipo')).toBeNull();
  expect(screen.queryByText('Dados do faturamento')).toBeNull();
  expect(api.get).not.toHaveBeenCalledWith('/office/billing-settings', undefined, expect.anything());
});

it('os dados são editados na própria página: o Salvar só acende com alteração, e o Cancelar volta ao que está salvo', async () => {
  open();
  const name = await screen.findByDisplayValue('Silva Advogados');
  const save = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Salvar' });
  expect(save().disabled).toBe(true);
  expect(screen.queryByRole('button', { name: 'Cancelar' })).toBeNull();
  const patch = vi.spyOn(api, 'patch').mockResolvedValue({} as never);
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  fireEvent.change(name, { target: { value: 'Silva e Souza Advogados' } });
  await waitFor(() => expect(save().disabled).toBe(false));
  expect(screen.getByRole('button', { name: 'Cancelar' })).toBeTruthy();
  fireEvent.click(save());
  await waitFor(() =>
    expect([...patch.mock.calls, ...put.mock.calls]).toContainEqual([
      '/office',
      expect.objectContaining({ name: 'Silva e Souza Advogados' }),
    ]),
  );
});

it('depois de salvar, voltar um campo ao valor da abertura também é uma alteração', async () => {
  const office = open();
  const name = await screen.findByDisplayValue('Silva Advogados');
  // A releitura da página demora mais do que a pessoa: só a consulta feita ao salvar responde.
  vi.mocked(api.get).mockImplementation(
    async (_path, _query, options) =>
      (options?.signal
        ? new Promise(() => undefined)
        : { ...office, name: 'Silva e Souza Advogados' }) as never,
  );
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Salvar' });
  const change = async (value: string) => {
    fireEvent.change(name, { target: { value } });
    await waitFor(() => expect(save.disabled).toBe(false));
    fireEvent.click(save);
  };
  await change('Silva e Souza Advogados');
  await screen.findByText('Dados do escritório atualizados.');
  await change('Silva Advogados');
  await waitFor(() =>
    expect(put).toHaveBeenLastCalledWith('/office', expect.objectContaining({ name: 'Silva Advogados' })),
  );
});

it('salvar não desfaz o que outro administrador gravou com o formulário aberto', async () => {
  // O endereço cadastrado no Super Admin não traz o tipo nem o país.
  const office = open(undefined, { city: 'Curitiba' });
  const name = await screen.findByDisplayValue('Silva Advogados');
  vi.mocked(api.get).mockResolvedValue({
    ...office,
    phone: '(41) 3333-4444',
    practiceAreas: ['Cível'],
    address: { city: 'Londrina' },
  });
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  fireEvent.change(name, { target: { value: 'Silva e Souza Advogados' } });
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Salvar' });
  await waitFor(() => expect(save.disabled).toBe(false));
  fireEvent.click(save);
  await waitFor(() =>
    expect(put).toHaveBeenCalledExactlyOnceWith(
      '/office',
      expect.objectContaining({
        name: 'Silva e Souza Advogados',
        phone: '(41) 3333-4444',
        practiceAreas: ['Cível'],
        address: expect.objectContaining({ city: 'Londrina' }),
      }),
    ),
  );
});

it('envia o logotipo e mostra o motivo quando o servidor recusa a imagem', async () => {
  open(false);
  // Sem logotipo, a linha dos dados traz o botão que abre a escolha do arquivo oculto.
  const send = await screen.findByRole('button', { name: 'Enviar logotipo' });
  expect(screen.getByText('Logotipo')).toBeTruthy();
  expect(screen.queryByRole('heading', { name: 'Logotipo' })).toBeNull();
  const picker = vi
    .spyOn(screen.getByLabelText<HTMLInputElement>('Arquivo do logotipo'), 'click')
    .mockImplementation(() => undefined);
  send.focus();
  expect(document.activeElement).toBe(send);
  fireEvent.click(send);
  expect(picker).toHaveBeenCalledTimes(1);
  const upload = vi.spyOn(api, 'upload').mockRejectedValueOnce(
    new ApiError(422, 'VALIDATION_ERROR', 'Revise os campos indicados', {
      fieldErrors: [{ path: 'file', message: 'Formato inválido. Envie uma imagem PNG, JPG ou GIF.' }],
    }),
  );
  const file = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], 'logo.png', { type: 'image/png' });
  fireEvent.change(screen.getByLabelText('Arquivo do logotipo'), { target: { files: [file] } });
  await waitFor(() => expect(upload).toHaveBeenCalledWith('/office/logo', expect.any(FormData)));
  expect(await screen.findByText('Formato inválido. Envie uma imagem PNG, JPG ou GIF.')).toBeTruthy();
  expect(screen.queryByText('Revise os campos indicados')).toBeNull();
});

it('com logotipo, mostra a imagem e remove depois de confirmar', async () => {
  open(true);
  expect((await screen.findByRole('img', { name: 'Logotipo do escritório' })).getAttribute('src')).toMatch(
    /^\/api\/v1\/office\/logo\?v=\d+$/,
  );
  const remove = vi.spyOn(api, 'del').mockResolvedValue(undefined as never);
  expect(screen.queryByRole('button', { name: 'Enviar logotipo' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Trocar logotipo' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remover logotipo' }));
  const dialog = await screen.findByRole('dialog', { name: 'Remover logotipo' });
  expect(remove).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remover' }));
  await waitFor(() => expect(remove).toHaveBeenCalledWith('/office/logo'));
});

it('a limpeza do financeiro diz para qual situação voltam os honorários e as despesas', async () => {
  open();
  await screen.findByDisplayValue('Silva Advogados');
  fireEvent.click(screen.getByRole('button', { name: 'Limpar dados do financeiro' }));
  const dialog = await screen.findByRole('dialog', { name: 'Limpar dados do financeiro' });
  expect(dialog.textContent).toContain(
    'Os honorários que estavam em fatura voltam para "A faturar" e as despesas, para "A reembolsar", inclusive os já recebidos e as já reembolsadas.',
  );
});

it('a limpeza da conta diz o que sai, o que fica e o que não é excluído fora do Orvya', async () => {
  open();
  await screen.findByDisplayValue('Silva Advogados');
  fireEvent.click(screen.getByRole('button', { name: 'Limpar toda a conta' }));
  const dialog = await screen.findByRole('dialog', { name: 'Limpeza de conta' });
  expect(dialog.textContent).not.toContain('Todas as informações do escritório');
  for (const text of [
    'conversas do Orvya IA',
    'envelopes',
    'cálculos',
    'publicações',
    'Usuários, equipes, modelos',
  ])
    expect(dialog.textContent).toContain(text);
  expect(dialog.textContent).toContain('As cobranças no provedor e os envelopes no ODSign continuam lá');
});
