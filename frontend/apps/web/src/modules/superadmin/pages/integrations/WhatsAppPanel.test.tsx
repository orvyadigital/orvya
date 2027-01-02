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
  appWebhook: { url: 'https://outro.exemplo.com.br/webhooks/whatsapp', at: '2026-12-28T12:00:00.000Z' },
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
  // A busca comum aos seletores do painel, que não pede a área Clientes.
  expect(get).toHaveBeenCalledWith('/superadmin/options/tenants', { q: 'Teste' });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      '/superadmin/integrations/whatsapp',
      expect.objectContaining({ release: 'SELECTED', tenantIds: ['t1'] }),
    ),
  );
});

it('passa os eventos do aplicativo para o Orvya e esconde o botão depois', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue(VIEW);
  const test = { pending: false, run: vi.fn() } as unknown as IntegrationTest;
  const page = (view: WhatsAppPlatformView) => (
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <WhatsAppPanel view={view} test={test} />
      </FeedbackProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(page(VIEW));
  expect(screen.getByText('https://outro.exemplo.com.br/webhooks/whatsapp')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Receber eventos no Orvya' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Receber no Orvya' }));
  await waitFor(() => expect(post).toHaveBeenCalledWith('/superadmin/integrations/whatsapp/webhook'));

  rerender(page({ ...VIEW, appWebhook: { url: VIEW.callbackUrl, at: '2026-12-28T12:00:00.000Z' } }));
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Receber eventos no Orvya', hidden: true })).toBeNull(),
  );
});

it('libera o QR Code à parte, com o aviso de banimento', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue(VIEW);
  const qr = {
    configured: true,
    release: 'OFF' as const,
    tenants: [],
    lastTest: null,
    connections: { active: 0, reconnect: 0, restricted: 0 },
  };
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <WhatsAppPanel
          view={{ ...VIEW, qr }}
          test={{ pending: false, run: vi.fn() } as unknown as IntegrationTest}
        />
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Escolher quem pode usar' }));
  await screen.findByText('O WhatsApp pode banir os números conectados assim.');
  fireEvent.click(screen.getByRole('radio', { name: 'Todos os escritórios com a função no plano' }));
  fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith('/superadmin/integrations/whatsapp/qr', {
      release: 'ALL',
      tenantIds: [],
    }),
  );
});
