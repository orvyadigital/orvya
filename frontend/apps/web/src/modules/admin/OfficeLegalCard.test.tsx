import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import { OfficeLegalSection } from './OfficeLegalCard';

vi.mock('@/modules/captain/brand', () => ({ useIaName: () => 'Orvya IA' }));
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});

const ana = { name: 'Ana Lima', oab: 'PR 1.234', signs: 'ALL' };
const office = {
  name: 'Silva Advogados',
  address: null,
  legalName: 'Silva Advogados S/S',
  piecesCity: 'Curitiba',
  legalProfile: { signers: [ana] },
};
/** Abre a seção com os dados do escritório e devolve o campo da cidade. */
async function openSection() {
  vi.spyOn(api, 'get').mockResolvedValue(office);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>
          <OfficeLegalSection />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.findByDisplayValue('Curitiba');
}
async function saveCity(field: HTMLElement, city: string) {
  fireEvent.change(field, { target: { value: city } });
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Salvar' });
  await waitFor(() => expect(save.disabled).toBe(false));
  fireEvent.click(save);
}

it('depois de salvar, voltar um campo ao valor da abertura também é uma alteração', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  const city = await openSection();
  // A releitura da página demora mais do que a pessoa: só a consulta feita ao salvar responde.
  vi.mocked(api.get).mockImplementation(
    async (_path, _query, options) =>
      (options?.signal ? new Promise(() => undefined) : { ...office, piecesCity: 'Londrina' }) as never,
  );
  await saveCity(city, 'Londrina');
  await screen.findByText('Peças e assinaturas atualizadas.');
  await saveCity(city, 'Curitiba');
  await waitFor(() =>
    expect(put).toHaveBeenLastCalledWith(
      '/office/legal',
      expect.objectContaining({ piecesCity: 'Curitiba' }),
    ),
  );
});

it('salvar mantém o signatário que outro administrador incluiu com o formulário aberto', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  const city = await openSection();
  const signers = [ana, { name: 'Bruno Reis', oab: 'PR 5.678', signs: 'WHEN_INDICATED' }];
  vi.mocked(api.get).mockResolvedValue({ ...office, legalProfile: { signers } });
  await saveCity(city, 'Londrina');
  await waitFor(() =>
    expect(put).toHaveBeenCalledExactlyOnceWith(
      '/office/legal',
      expect.objectContaining({
        piecesCity: 'Londrina',
        legalProfile: expect.objectContaining({ signers }),
      }),
    ),
  );
});
