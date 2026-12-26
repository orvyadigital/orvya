import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FeedbackProvider } from '@orvya/ui';
import { api } from '@/lib/api';
import { AgreementsPanel } from './AgreementsPanel';
import { MatterAgreementsCard } from './MatterAgreementsCard';
import { monthly, type AgreementSettings, type Authorization, type MatterAgreements } from './api';

const state = vi.hoisted(() => ({ enabled: true, admin: true }));

vi.mock('@/lib/auth', async (original) => ({
  ...(await original<typeof import('@/lib/auth')>()),
  usePerms: () => ({ can: () => state.admin, readOnly: false }),
  useMe: () => ({
    membership: { profile: state.admin ? 'COORDINATOR' : 'COLLABORATOR', isAdmin: state.admin },
    features: state.enabled ? { agreements: true } : {},
  }),
}));

const request: Authorization = {
  id: 'p1',
  matterId: 'm1',
  status: 'PENDING',
  expired: false,
  fromAssistant: true,
  reason: 'Perdeu o emprego.',
  requested: [
    { dueDate: '2099-01-31', cents: 9000 },
    { dueDate: '2099-02-28', cents: 9000 },
  ],
  granted: [],
  note: null,
  expiresAt: null,
  createdAt: '2026-12-20T12:00:00.000Z',
  decidedAt: null,
  decidedBy: null,
};
const matter: MatterAgreements = {
  debtorHasLawyer: false,
  canEdit: true,
  canDecide: true,
  agreements: [],
  authorizations: [request],
};
const settings: AgreementSettings = {
  writesEnabled: false,
  hasKey: false,
  keyCreatedAt: null,
  inboxId: null,
  maxInstallments: 3,
  minInstallment: '100',
  surchargePct: '8',
  roundTo: '5',
  firstDueDays: 30,
  templateId: null,
  accountId: null,
  titleItemId: null,
  responsibleId: null,
  responsibleTeamId: null,
  webhookUrl: null,
  hasWebhookSecret: false,
  pending: ['Escolha o modelo do termo.'],
  options: {
    templates: [{ id: 't1', name: 'Acordo' }],
    accounts: [],
    titles: [],
    teams: [{ id: 'e1', name: 'Agenda' }],
    members: [{ id: 'u1', name: 'Ana' }],
  },
};

function show(ui: ReactNode) {
  const get = vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/agreements/settings') return settings as never;
    if (url === '/agreements/authorizations') return [] as never;
    return matter as never;
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FeedbackProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
  return get;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  state.enabled = true;
  state.admin = true;
});

describe('acordos no processo', () => {
  it('não aparece nem consulta fora do escritório preparado', () => {
    state.enabled = false;
    const get = show(<MatterAgreementsCard matterId="m1" />);
    expect(get).not.toHaveBeenCalled();
    expect(screen.queryByText('Acordos pelo WhatsApp')).toBeNull();
  });

  it('aprova o pedido com as parcelas pedidas, mês a mês', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({} as never);
    show(<MatterAgreementsCard matterId="m1" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Aprovar' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Aprovar' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    expect(post.mock.calls[0]).toEqual([
      '/agreements/authorizations/p1/decide',
      {
        approve: true,
        installments: [
          { dueDate: '2099-01-31', value: '90.00' },
          { dueDate: '2099-02-28', value: '90.00' },
        ],
        validDays: 3,
        note: null,
      },
    ]);
  });

  it('marca que a parte devedora tem advogado', async () => {
    const patch = vi.spyOn(api, 'patch').mockResolvedValue({} as never);
    show(<MatterAgreementsCard matterId="m1" />);
    fireEvent.click(await screen.findByRole('switch'));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/agreements/matters/m1/debtor-lawyer', { debtorHasLawyer: true }),
    );
  });

  it('repete o dia e cai no último quando o mês é mais curto', () => {
    expect([0, 1, 2, 12].map((n) => monthly('2027-01-31', n))).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2028-01-31',
    ]);
  });
});

describe('configuração dos acordos', () => {
  it('mostra a chave gerada uma vez', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ key: 'chave-de-teste' } as never);
    show(<AgreementsPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Gerar chave' }));
    expect(await screen.findByText('chave-de-teste')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Já copiei' }));
    await waitFor(() => expect(screen.queryByText('chave-de-teste')).toBeNull());
  });

  it('salva só o que mudou', async () => {
    const patch = vi.spyOn(api, 'patch').mockResolvedValue(settings as never);
    show(<AgreementsPanel />);
    fireEvent.change(await screen.findByLabelText(/Modelo do termo/), { target: { value: 't1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith('/agreements/settings', { templateId: 't1' }));
  });

  it('escolhe uma equipe como responsável, sem pessoa', async () => {
    const patch = vi.spyOn(api, 'patch').mockResolvedValue(settings as never);
    show(<AgreementsPanel />);
    fireEvent.change(await screen.findByLabelText(/Responsável pela tarefa/), {
      target: { value: 'team:e1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(patch).toHaveBeenCalledWith('/agreements/settings', {
        responsibleId: null,
        responsibleTeamId: 'e1',
      }),
    );
  });

  it('não pede a configuração para quem não administra', () => {
    state.admin = false;
    expect(show(<AgreementsPanel />)).not.toHaveBeenCalled();
  });
});
