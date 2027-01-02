import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import SettingsTab from './SettingsTab';

const access = vi.hoisted(() => ({ admin: true }));
vi.mock('@/lib/auth', () => ({
  usePerms: () => ({
    can: (action: string) => action === 'financial.access' || access.admin,
    feature: () => true,
    readOnly: false,
  }),
}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  access.admin = true;
  openedNumber.current = 8;
});

/** Número da próxima fatura no servidor, que pode mudar com a tela aberta. */
const openedNumber = { current: 8 };

function openSettings(extra: { taxes?: { name: string; pct: number; minRetention: number }[] } = {}) {
  const billing = {
    nextInvoiceNumber: 8,
    taxes: [],
    simplesNacional: true,
    serviceType: 'Serviço antigo',
    notes: 'Observações antigas',
    ...extra,
  };
  vi.spyOn(api, 'get').mockImplementation(
    async (path) =>
      (path === '/office/billing-settings'
        ? { ...billing, nextInvoiceNumber: openedNumber.current }
        : []) as never,
  );
  render(
    <MemoryRouter initialEntries={['/app/config/finance/billing']}>
      <QueryClientProvider client={new QueryClient()}>
        <FeedbackProvider>
          <Routes>
            <Route path="/app/config/:tab/*" element={<SettingsTab />} />
          </Routes>
        </FeedbackProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

it('edita somente os campos de faturamento exibidos no Financeiro', async () => {
  const save = vi.spyOn(api, 'put').mockResolvedValue({});
  openSettings();
  const number = await screen.findByLabelText(/Próxima fatura/);
  expect(screen.queryByDisplayValue('Serviço antigo')).toBeNull();
  expect(screen.queryByDisplayValue('Observações antigas')).toBeNull();
  // Sem alteração, não há o que salvar.
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Salvar' }).disabled).toBe(true);
  fireEvent.change(number, { target: { value: '9' } });
  fireEvent.click(await saveButton());
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('/office/billing-settings', {
      nextInvoiceNumber: 9,
      taxes: [],
      simplesNacional: true,
    }),
  );
});

it('depois de salvar, voltar o número ao da abertura também é uma alteração', async () => {
  const save = vi.spyOn(api, 'put').mockResolvedValue({});
  openSettings();
  const number = await screen.findByLabelText(/Próxima fatura/);
  // A releitura da página demora mais do que a pessoa: só a consulta feita ao salvar responde.
  vi.mocked(api.get).mockImplementation(
    async (_path, _query, options) =>
      (options?.signal
        ? new Promise(() => undefined)
        : { nextInvoiceNumber: 9, taxes: [], simplesNacional: true }) as never,
  );
  fireEvent.change(number, { target: { value: '9' } });
  fireEvent.click(await saveButton());
  await screen.findByText('Dados do faturamento atualizados.');
  fireEvent.change(number, { target: { value: '8' } });
  fireEvent.click(await saveButton());
  await waitFor(() =>
    expect(save).toHaveBeenLastCalledWith(
      '/office/billing-settings',
      expect.objectContaining({ nextInvoiceNumber: 8 }),
    ),
  );
});

it('salvar os impostos não volta o número, que avançou com uma fatura emitida com a tela aberta', async () => {
  const save = vi.spyOn(api, 'put').mockResolvedValue({});
  openSettings({ taxes: [{ name: 'ISS', pct: 1.5, minRetention: 10 }] });
  fireEvent.change(await screen.findByLabelText('Nome do imposto'), { target: { value: 'ISSQN' } });
  openedNumber.current = 12;
  fireEvent.click(await saveButton());
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      '/office/billing-settings',
      expect.objectContaining({
        nextInvoiceNumber: 12,
        taxes: [expect.objectContaining({ name: 'ISSQN' })],
      }),
    ),
  );
});

it('o acesso direto sem permissão administrativa não consulta o faturamento', async () => {
  access.admin = false;
  openSettings();
  // Abre em Contas, que a pessoa acessa.
  expect(await screen.findByRole('button', { name: 'Adicionar conta' })).toBeTruthy();
  expect(screen.queryByText('Próxima fatura')).toBeNull();
  expect(api.get).not.toHaveBeenCalledWith('/office/billing-settings', undefined, expect.anything());
});

const iss = { name: 'ISS', pct: 1.5, minRetention: 10 };
/** O Salvar só acende depois da alteração. */
async function saveButton() {
  const button = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Salvar' });
  await waitFor(() => expect(button().disabled).toBe(false));
  return button();
}
async function editBilling(taxes = [iss]) {
  openSettings({ taxes });
  await screen.findByLabelText(/Próxima fatura/);
}

it('a retenção é descrita sobre os honorários, que são a base do cálculo', async () => {
  openSettings({ taxes: [iss] });
  expect(await screen.findByText(/retidos sobre os honorários da fatura/)).toBeTruthy();
});

it('o percentual aparece e é digitado com vírgula', async () => {
  const save = vi.spyOn(api, 'put').mockResolvedValue({});
  await editBilling();
  const pct = screen.getByLabelText<HTMLInputElement>('Percentual');
  expect(pct.value).toBe('1,5');
  fireEvent.change(pct, { target: { value: '2,75' } });
  expect(pct.value).toBe('2,75');
  fireEvent.click(await saveButton());
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith(
      '/office/billing-settings',
      expect.objectContaining({ taxes: [{ name: 'ISS', pct: 2.75, minRetention: 10 }] }),
    ),
  );
});

it('número da fatura grande demais é recusado no campo', async () => {
  const save = vi.spyOn(api, 'put').mockResolvedValue({});
  await editBilling([]);
  // A emissão guarda o número seguinte: o último aceito fica um abaixo do limite da coluna.
  fireEvent.change(screen.getByLabelText(/Próxima fatura/), { target: { value: '2147483647' } });
  fireEvent.click(await saveButton());
  expect(await screen.findByText('Informe um número de até 2.147.483.646')).toBeTruthy();
  expect(save).not.toHaveBeenCalled();
});

it('imposto sem percentual ou sem mínimo não é gravado como zero', async () => {
  const save = vi.spyOn(api, 'put').mockResolvedValue({});
  await editBilling([]);
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar imposto' }));
  fireEvent.change(screen.getByLabelText('Nome do imposto'), { target: { value: 'ISS' } });
  fireEvent.click(await saveButton());
  await waitFor(() => expect(screen.getAllByText('Obrigatório')).toHaveLength(2));
  expect(save).not.toHaveBeenCalled();
});
