import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/lib/api';
import type { IntegrationTest, WhatsAppPlatformView } from './shared';
import { WhatsAppPanel } from './WhatsAppPanel';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: { id: 'sa', platformRole: 'SUPER_ADMIN', platformAreas: ['PLATFORM'], isPrimarySuperAdmin: true },
    features: {},
  }),
}));
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
afterEach(() => {
  cleanup();
  client.clear();
  vi.restoreAllMocks();
});

const VIEW: WhatsAppPlatformView = {
  configured: true,
  appId: '100',
  configId: '200',
  secretMasked: '••••1234',
  transcriptionMasked: null,
  callbackUrl: 'https://app.exemplo.com.br/api/v1/webhooks/whatsapp',
  release: 'SELECTED',
  tenants: [],
  lastTest: null,
  connections: { active: 0, reconnect: 0, lastEventAt: null },
};

it('libera o WhatsApp para um escritório escolhido na busca', async () => {
  const get = vi
    .spyOn(api, 'get')
    .mockResolvedValue({ data: [{ id: 't1', name: 'Escritório Teste' }], page: 1, pageSize: 20, total: 1 });
  const put = vi.spyOn(api, 'put').mockResolvedValue(VIEW);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <WhatsAppPanel view={VIEW} test={{ pending: false, run: vi.fn() } as unknown as IntegrationTest} />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Editar|Configurar/ }));
  await screen.findByLabelText('Escritórios liberados');
  fireEvent.click(screen.getByRole('button', { name: 'Mostrar opções' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Escritórios liberados' }), {
    target: { value: 'Teste' },
  });
  fireEvent.click(await screen.findByRole('option', { name: /Escritório/ }));
  expect(get).toHaveBeenCalledWith('/superadmin/tenants', expect.objectContaining({ q: 'Teste' }));
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      '/superadmin/integrations/whatsapp',
      expect.objectContaining({ release: 'SELECTED', tenantIds: ['t1'] }),
    ),
  );
});
