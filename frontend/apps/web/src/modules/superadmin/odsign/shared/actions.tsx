import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import type { MenuItem } from '@orvya/ui';
import { date, money } from '@/lib/format';
import { useOds, useOdsAction } from '../client';
import { odsPath } from '../paths';
import { useOdsConfirm, type OdsTone } from '../ui';
import type { OdsImpersonateTarget, OdsPayment, OdsUserRow } from './types';

// Ações de conta, usuário e cobrança do ODSign, com os mesmos avisos de lá: o que muda e se dá para desfazer.

const many = (n: number, one: string, others: string) =>
  `${n.toLocaleString('pt-BR')} ${n === 1 ? one : others}`;

const SUSPEND = [
  'As pessoas da conta saem do app na próxima ação e não entram até a reativação. A API e os aplicativos conectados param de responder.',
  'Quem já recebeu um envelope continua podendo assinar. Os links curtos da conta deixam de abrir.',
  'Para voltar, use Reativar: as pessoas entram de novo, mas as sessões encerradas não voltam.',
];
const DELETE_ACCOUNT = [
  'A conta sai de vez com os usuários, envelopes, documentos, contatos e links curtos. A assinatura é cancelada.',
  'Os envelopes em curso são anulados antes, e quem ia assinar recebe o aviso por e-mail.',
  'Do que já foi pago, ficam só o valor, a data e o CPF ou CNPJ, por 5 anos.',
  'Não dá para desfazer.',
];

interface AccountRef {
  id: number;
  name: string;
  plan?: string | null;
}
export function useOdsAccountActions() {
  const { run, pending } = useOdsAction();
  const ask = useOdsConfirm();
  const about = (a: AccountRef) => [
    { label: 'Conta', value: a.name },
    ...(a.plan ? [{ label: 'Plano', value: a.plan }] : []),
  ];
  return {
    pending,
    suspend: async (a: AccountRef) =>
      (await ask({
        title: `Suspender ${a.name}?`,
        details: about(a),
        body: SUSPEND,
        confirm: 'Suspender conta',
        danger: true,
      })) && !!(await run('POST', `/contas/${a.id}/status`, { status: 'suspended' })),
    reactivate: async (a: { id: number }) =>
      !!(await run('POST', `/contas/${a.id}/status`, { status: 'active' })),
    /** `owed`: uso ainda não cobrado, que a exclusão dispensa. */
    remove: async (a: AccountRef, owed = 0) =>
      (await ask({
        title: `Excluir ${a.name}?`,
        details: [...about(a), ...(owed ? [{ label: 'Uso ainda não cobrado', value: money(owed) }] : [])],
        body: [
          ...(owed
            ? [
                `Os ${money(owed)} de uso são dispensados. Para receber antes, cancele e use Cobrar já o uso, na aba Faturas.`,
              ]
            : []),
          ...DELETE_ACCOUNT,
        ],
        confirm: owed ? 'Dispensar e excluir' : 'Excluir conta',
        danger: true,
      })) && !!(await run('DELETE', `/contas/${a.id}`, owed ? { forgive_usage: true } : {})),
    bulk: async (action: 'suspend' | 'activate' | 'delete', ids: number[]) => {
      const n = many(ids.length, 'conta', 'contas');
      const ok =
        action === 'activate' ||
        (await ask({
          title: `${action === 'suspend' ? 'Suspender' : 'Excluir'} ${n}?`,
          body: action === 'suspend' ? SUSPEND : DELETE_ACCOUNT,
          confirm: action === 'suspend' ? 'Suspender' : 'Excluir',
          danger: true,
        }));
      return ok && !!(await run('POST', '/contas/lote', { action, ids }));
    },
  };
}

export function odsUserStatus(u: Pick<OdsUserRow, 'status' | 'account_suspended'>): {
  label: string;
  tone: OdsTone;
} {
  if (u.status !== 'active') return { label: 'Bloqueado', tone: 'danger' };
  if (u.account_suspended) return { label: 'Conta suspensa', tone: 'warning' };
  return { label: 'Ativo', tone: 'success' };
}
/** O que muda para quem passa a outra conta. */
export const MOVE_EFFECT = [
  'Só o acesso muda de conta. Os envelopes, modelos e pastas ficam na conta de origem, com o administrador dela.',
  'Os tokens da API que a pessoa criou e os aplicativos que ela conectou deixam de funcionar, e ela entra de novo, já na conta nova.',
];

export type OdsUserBulk = 'block' | 'unblock' | 'logout' | 'move' | 'delete';
export function useOdsUserActions() {
  const { canWrite } = useOds();
  const { run, pending } = useOdsAction();
  const ask = useOdsConfirm();
  const navigate = useNavigate();
  const people = (n: number) => many(n, 'usuário', 'usuários');
  const endSessions = async (u: Pick<OdsUserRow, 'id' | 'name' | 'email'>) =>
    (await ask({
      title: `Encerrar as sessões de ${u.name}?`,
      details: [
        { label: 'Usuário', value: u.name },
        { label: 'E-mail', value: u.email },
      ],
      body: [
        'A pessoa sai na hora de todos os navegadores e dos apps do celular, e o que não salvou se perde.',
        'Ela entra de novo com a senha de sempre.',
      ],
      confirm: 'Encerrar sessões',
      danger: true,
    })) && !!(await run('POST', `/usuarios/${u.id}/encerrar-sessoes`));
  const remove = async (u: Pick<OdsUserRow, 'id' | 'name' | 'email' | 'account'>) =>
    (await ask({
      title: `Excluir ${u.name}?`,
      details: [
        { label: 'Usuário', value: u.name },
        { label: 'E-mail', value: u.email },
        ...(u.account ? [{ label: 'Conta', value: u.account }] : []),
      ],
      body: [
        `${u.name} sai de vez e não entra mais. Os envelopes, modelos e pastas passam para o administrador da conta.`,
        'Não dá para desfazer.',
      ],
      confirm: 'Excluir',
      danger: true,
    })) && !!(await run('DELETE', `/usuarios/${u.id}`));
  const resetLink = async (u: Pick<OdsUserRow, 'id' | 'name' | 'email'>) =>
    (await ask({
      title: `Enviar o link de senha para ${u.name}?`,
      details: [
        { label: 'Usuário', value: u.name },
        { label: 'E-mail', value: u.email },
      ],
      body: [
        'A pessoa recebe um e-mail com o link para criar outra senha. Até ela criar, a de hoje continua valendo.',
      ],
      confirm: 'Enviar link',
    })) && !!(await run('POST', `/usuarios/${u.id}/senha-link`));
  /**
   * Menu ⋮ de um usuário de cliente, igual na lista, na conta e no perfil. Quem só consulta tem o que não muda nada.
   * `removed`: para onde ir depois da exclusão, na página da própria pessoa.
   */
  const menu = (
    u: OdsUserRow,
    opts: {
      edit: () => void;
      detail?: boolean;
      impersonate: (u: OdsImpersonateTarget) => void;
      removed?: () => void;
    },
  ): MenuItem[] => [
    { label: 'Abrir perfil', hidden: !opts.detail, onClick: () => navigate(odsPath.user(u.id)) },
    { label: 'Editar', hidden: !canWrite, onClick: opts.edit },
    {
      label: u.impersonate_refusal ? 'Acessar para atendimento (conta suspensa)' : 'Acessar para atendimento',
      disabled: !!u.impersonate_refusal,
      hidden: u.status !== 'active' || u.is_superadmin,
      onClick: () => opts.impersonate(u),
    },
    { separator: true, hidden: !canWrite },
    { label: 'Enviar link de senha', hidden: !canWrite, onClick: () => void resetLink(u) },
    { label: 'Encerrar sessões', hidden: !canWrite, onClick: () => void endSessions(u) },
    { separator: true, hidden: !canWrite || u.is_superadmin },
    {
      label: 'Excluir',
      danger: true,
      hidden: !canWrite || u.is_superadmin,
      onClick: () => void remove(u).then((ok) => ok && opts.removed?.()),
    },
  ];
  const bulk = async (action: OdsUserBulk, ids: number[], extra: Record<string, unknown> = {}) => {
    const n = people(ids.length);
    const asks: Partial<Record<OdsUserBulk, { title: string; body: string[]; confirm: string }>> = {
      delete: {
        title: `Excluir ${n}?`,
        body: [
          'Quem é excluído sai de vez. Os envelopes, modelos e pastas passam para o administrador da conta.',
          'Não dá para desfazer.',
        ],
        confirm: 'Excluir',
      },
      block: {
        title: `Bloquear ${n}?`,
        body: [
          'As pessoas saem do site na hora e não entram até o desbloqueio. O app do celular avisa que o acesso está suspenso, e os tokens da API param de responder.',
          'Quem já recebeu um envelope continua podendo assinar.',
        ],
        confirm: 'Bloquear',
      },
      logout: {
        title: `Encerrar as sessões de ${n}?`,
        body: [
          'Todos saem na hora dos navegadores e dos apps do celular, e o que não salvaram se perde.',
          'Cada pessoa entra de novo com a senha de sempre.',
        ],
        confirm: 'Encerrar sessões',
      },
    };
    const confirm = asks[action];
    if (confirm && !(await ask({ ...confirm, danger: true }))) return false;
    return !!(await run('POST', '/usuarios/lote', { action, ids, ...extra }));
  };
  return { pending, menu, bulk, endSessions, remove, resetLink };
}

export const ODS_BILLING_TYPES = [
  { value: 'UNDEFINED', label: 'Cliente escolhe' },
  { value: 'PIX', label: 'Pix' },
  { value: 'BOLETO', label: 'Boleto' },
  { value: 'CREDIT_CARD', label: 'Cartão' },
];
export const odsBillingType = (type: string | null) =>
  ODS_BILLING_TYPES.find((t) => t.value === type)?.label ?? '—';
/** Só as em aberto e as vencidas podem ser pagas ou canceladas. */
export const odsSettled = (p: Pick<OdsPayment, 'status'>) => !['pending', 'overdue'].includes(p.status);
const BILLING_TONES: Record<string, OdsTone> = {
  received: 'success',
  active: 'success',
  overdue: 'danger',
  pending: 'warning',
  courtesy: 'info',
  trial: 'info',
};
export const odsBillingTone = (status: string | null | undefined): OdsTone =>
  BILLING_TONES[status ?? ''] ?? 'neutral';

/** A situação da cobrança, com a mesma palavra das do Orvya. */
export const odsPaymentStatus = (p: Pick<OdsPayment, 'status' | 'status_label'>) =>
  p.status === 'pending' ? 'Em aberto' : p.status_label;

export function useOdsPaymentActions() {
  const { run, pending } = useOdsAction();
  const ask = useOdsConfirm();
  const navigate = useNavigate();
  const about = (p: OdsPayment) => [
    { label: 'Conta', value: p.account ?? '—' },
    { label: 'Valor', value: money(p.value) },
    { label: 'Vencimento', value: date(p.due_date) },
    ...(p.description ? [{ label: 'Descrição', value: p.description }] : []),
  ];
  const settles = (p: OdsPayment) =>
    p.status === 'overdue'
      ? [
          `Se não restar outra cobrança vencida, a assinatura volta a ativa${p.suspended_by_billing ? ' e a conta, com os envios parados por inadimplência, volta a enviar' : ''}.`,
        ]
      : [];
  const pay = async (p: OdsPayment) =>
    (await ask({
      title: 'Marcar a cobrança como paga?',
      details: about(p),
      body: [
        p.asaas
          ? 'A cobrança passa a paga hoje e o recebimento em dinheiro é registrado no meio de pagamento: o link deixa de cobrar.'
          : 'A cobrança passa a paga hoje (ela só existe no ODSign: nada é cobrado nem baixado no meio de pagamento).',
        p.order_plan
          ? `É o 1º pagamento da contratação do plano ${p.order_plan}: o plano passa a valer na hora, a assinatura anterior é cancelada e o cupom do pedido, se houver, conta como usado.`
          : 'Os administradores da conta recebem o aviso de pagamento confirmado.',
        ...settles(p),
        'Não dá para desfazer por aqui.',
      ],
      confirm: 'Marcar como paga',
    })) && !!(await run('POST', `/cobrancas/${p.id}/pagar`));
  const cancel = async (p: OdsPayment) =>
    (await ask({
      title: 'Cancelar a cobrança?',
      details: about(p),
      body: [
        p.asaas
          ? 'A cobrança é cancelada e excluída no meio de pagamento: o link deixa de funcionar.'
          : 'A cobrança é cancelada (ela só existe no ODSign).',
        p.order_plan
          ? `O pedido da contratação do plano ${p.order_plan} fica sem cobrança: a conta continua no plano atual.`
          : 'A assinatura da conta continua: as próximas cobranças seguem saindo.',
        ...settles(p),
        'Não dá para desfazer: para cobrar de novo, crie outra cobrança.',
      ],
      confirm: 'Cancelar cobrança',
      danger: true,
    })) && !!(await run('POST', `/cobrancas/${p.id}/cancelar`));
  const resend = async (p: OdsPayment, email?: string | null) =>
    (await ask({
      title: 'Reenviar o link da cobrança?',
      details: [...about(p), ...(email ? [{ label: 'E-mail', value: email }] : [])],
      body: ['O e-mail cadastrado na conta recebe agora o valor, o vencimento e o link de pagamento.'],
      confirm: 'Reenviar link',
    })) && !!(await run('POST', `/cobrancas/${p.id}/reenviar`));
  /**
   * Com uma ação em andamento, as que mudam ou reenviam a cobrança esperam a resposta. `email`: o da conta, quando a página o
   * tem, para quem reenvia ver o destino.
   */
  const menu = (p: OdsPayment, opts: { account?: boolean; email?: string | null } = {}): MenuItem[] => {
    const link = !!p.invoice_url && !p.debiting;
    const open = !odsSettled(p) && !p.debiting;
    return [
      {
        label: 'Abrir link de pagamento',
        hidden: !link,
        onClick: () => window.open(p.invoice_url!, '_blank', 'noopener'),
      },
      {
        label: 'Reenviar link',
        hidden: !link,
        disabled: pending,
        onClick: () => void resend(p, opts.email),
      },
      { label: 'Marcar como paga', hidden: !open, disabled: pending, onClick: () => void pay(p) },
      {
        label: 'Ver conta',
        hidden: !opts.account,
        onClick: () => navigate(odsPath.account(p.account_id, 'billing')),
      },
      { separator: true, hidden: !open },
      {
        label: 'Cancelar cobrança',
        danger: true,
        hidden: !open,
        disabled: pending,
        onClick: () => void cancel(p),
      },
    ];
  };
  return { pending, menu };
}

/** Ação simples com confirmação, para os botões das páginas. */
export function useOdsAsk() {
  const { run, pending } = useOdsAction();
  const ask = useOdsConfirm();
  const askRun = useCallback(
    async (
      request: Parameters<typeof ask>[0],
      method: Parameters<typeof run>[0],
      path: string,
      body?: Record<string, unknown>,
    ) => (await ask(request)) && !!(await run(method, path, body)),
    [ask, run],
  );
  return { askRun, pending };
}
