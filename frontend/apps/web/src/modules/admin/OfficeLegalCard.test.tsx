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

it('salvar mantém o signatário que outro administrador incluiu com o formulário aberto', async () => {
  const ana = { name: 'Ana Lima', oab: 'PR 1.234', signs: 'ALL' };
  const office = {
    name: 'Silva Advogados',
    address: null,
    legalName: 'Silva Advogados S/S',
    piecesCity: 'Curitiba',
    legalProfile: { signers: [ana] },
  };
  vi.spyOn(api, 'get').mockResolvedValue(office);
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>
          <OfficeLegalSection />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.change(await screen.findByDisplayValue('Curitiba'), { target: { value: 'Londrina' } });
  const signers = [ana, { name: 'Bruno Reis', oab: 'PR 5.678', signs: 'WHEN_INDICATED' }];
  vi.mocked(api.get).mockResolvedValue({ ...office, legalProfile: { signers } });
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Salvar' });
  await waitFor(() => expect(save.disabled).toBe(false));
  fireEvent.click(save);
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
