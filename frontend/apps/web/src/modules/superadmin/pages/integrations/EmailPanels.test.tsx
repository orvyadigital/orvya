import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackProvider } from '@orvya/ui';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiError, api } from '@/lib/api';
import { EmailIntegration } from './EmailPanels';
import { SmtpModal } from './modals';

vi.mock('@/lib/auth', () => ({
  useMe: () => ({
    user: {
      id: 'admin',
      platformRole: 'SUPER_ADMIN',
      platformAreas: ['PLATFORM'],
      isPrimarySuperAdmin: true,
    },
    memberships: [],
  }),
}));
const clients: QueryClient[] = [];
afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
});

const OVERVIEW = {
  api: {
    connected: true,
    enabled: true,
    address: 'envio@example.test',
    mailboxId: 'm1',
    fromName: 'Orvya',
    tokenSet: true,
    webhook: null,
    connectedAt: null,
    lastTest: null,
  },
  smtpConfigured: false,
  transport: 'api',
  inbox: {},
  stats: { byStatus: {}, total: 0, bounceRate: 0, byTemplate: [], daily: [], suppressed: 0 },
  reach: {
    connected: false,
    enabled: false,
    profileUuid: null,
    domain: null,
    brand: null,
    limits: null,
    lastSync: null,
  },
};
const blocked = (id: string) => ({
  id,
  email: `${id}@example.test`,
  reason: 'MANUAL',
  detail: null,
  bounceCount: 0,
  lastEventAt: '2026-12-30T12:00:00Z',
  suppressedUntil: null,
  active: true,
});

function open(
  tab: string,
  suppressions: (page: number) => unknown = () => undefined,
  overview: typeof OVERVIEW = OVERVIEW,
) {
  vi.spyOn(api, 'get').mockImplementation((async (path: string, query?: { page?: string }) => {
    if (path === '/superadmin/email') return overview;
    return suppressions(Number(query?.page));
  }) as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/?tab=${tab}`]}>
        <FeedbackProvider>
          <EmailIntegration defaultRecipient="admin@example.test" smtp={null} sent={null} />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it('o teste de envio que falha avisa em erro e deixa a janela aberta', async () => {
  vi.spyOn(api, 'post').mockResolvedValue({ ok: false, error: 'Caixa recusada.' } as never);
  open('api');
  fireEvent.click(await screen.findByRole('button', { name: 'Enviar teste' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  await waitFor(() =>
    expect(document.querySelector('[data-sonner-toast][data-type="error"]')?.textContent).toContain(
      'Falhou: Caixa recusada.',
    ),
  );
  expect(document.querySelector('[data-sonner-toast][data-type="success"]')).toBeNull();
  expect(dialog.isConnected).toBe(true);
});

it('a recusa do destinatário diz o motivo no aviso', async () => {
  vi.spyOn(api, 'post').mockRejectedValue(
    new ApiError(422, 'VALIDATION_ERROR', 'Revise os campos indicados', {
      fieldErrors: [{ path: 'to', message: 'E-mail inválido.' }],
    }),
  );
  open('api');
  fireEvent.click(await screen.findByRole('button', { name: 'Enviar teste' }));
  await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  await waitFor(() =>
    expect(document.querySelector('[data-sonner-toast][data-type="error"]')?.textContent).toContain(
      'E-mail inválido.',
    ),
  );
});

it('a falha ao ler os endereços bloqueados aparece como erro, e não como lista vazia', async () => {
  open('blocked', () => {
    throw new ApiError(500, 'INTERNAL', 'Não foi possível concluir.');
  });
  expect(await screen.findByText('Não foi possível concluir.')).toBeTruthy();
  expect(screen.queryByText(/Nenhum endereço bloqueado/)).toBeNull();
});

it('liberado o último endereço da página, a lista volta à anterior', async () => {
  let total = 21;
  vi.spyOn(api, 'del').mockImplementation((async () => void (total = 20)) as never);
  open('blocked', (page) => ({
    data: page === 1 ? [blocked('primeiro')] : total > 20 ? [blocked('ultimo')] : [],
    page,
    pageSize: 20,
    total,
  }));
  await screen.findByText('primeiro@example.test');
  fireEvent.click(screen.getByRole('button', { name: /Próxima/ }));
  await screen.findByText('ultimo@example.test');
  fireEvent.click(screen.getByRole('button', { name: 'Liberar' }));
  expect(await screen.findByText('primeiro@example.test')).toBeTruthy();
  expect(screen.queryByText(/Nenhum endereço bloqueado/)).toBeNull();
});

it('o Reach só é desconectado depois de confirmar na janela', async () => {
  const del = vi.spyOn(api, 'del').mockResolvedValue({} as never);
  open('reach', undefined, { ...OVERVIEW, reach: { ...OVERVIEW.reach, connected: true, enabled: true } });
  fireEvent.click(await screen.findByRole('button', { name: 'Desconectar' }));
  const dialog = await screen.findByRole('dialog');
  expect(del).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Desconectar' }));
  await waitFor(() => expect(del).toHaveBeenCalledWith('/superadmin/email/reach'));
});

it('SMTP: outro servidor pede a senha dele, e a porta e o remetente são conferidos antes de salvar', async () => {
  const put = vi.spyOn(api, 'put').mockResolvedValue({} as never);
  const client = new QueryClient();
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FeedbackProvider>
          <SmtpModal
            current={{
              configured: true,
              source: 'db',
              host: 'smtp.example.test',
              port: 587,
              security: 'STARTTLS',
              user: 'envio@example.test',
              fromName: 'Orvya',
              fromEmail: 'envio@example.test',
              passwordSet: true,
            }}
            onClose={() => undefined}
          />
        </FeedbackProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const save = await screen.findByRole('button', { name: 'Salvar' });
  expect(screen.getByText('Deixe em branco para manter a atual.')).toBeTruthy();
  expect(save).toHaveProperty('disabled', false);
  fireEvent.change(screen.getByLabelText(/^Servidor/), { target: { value: 'smtp.outro.test' } });
  expect(screen.getByText('O servidor ou o usuário mudou: informe a senha.')).toBeTruthy();
  expect(save).toHaveProperty('disabled', true);
  fireEvent.change(screen.getByLabelText(/^Senha/), { target: { value: 'senha-nova' } });
  expect(save).toHaveProperty('disabled', false);
  fireEvent.click(screen.getByRole('button', { name: 'Porta e segurança (opcional)' }));
  const fields = [
    [/^Porta/, '58a', '587'],
    [/^Nome do remetente/, ' ', 'Orvya'],
  ] as const;
  for (const [label, wrong, right] of fields) {
    fireEvent.change(screen.getByLabelText(label), { target: { value: wrong } });
    expect(save).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText(label), { target: { value: right } });
    expect(save).toHaveProperty('disabled', false);
  }
  fireEvent.click(save);
  await waitFor(() =>
    expect(put).toHaveBeenCalledWith(
      '/superadmin/integrations/smtp',
      expect.objectContaining({ host: 'smtp.outro.test', password: 'senha-nova' }),
    ),
  );
});
