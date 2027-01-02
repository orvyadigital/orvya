import { useQuery, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import type { Href } from 'expo-router';
import { useToday } from '@/components/Calendar';
import { useAccounts } from '@/features/financeiro/accounts';
import type { BillDetail } from '@/features/financeiro/bills';
import type { Entry } from '@/features/financeiro/entries';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { ApiError } from '@/lib/errors';
import { useCursorList } from '@/lib/lists';
import { charges } from './api';
import { codesOf, hasPanel, periodRange, type ChargePeriod } from './rules';
import type {
  CarnetDetail,
  Charge,
  ChargeAccountInfo,
  ChargeDetail,
  ChargeMirror,
  ChargesPage,
  ContactCharges,
} from './types';

/** Contas que emitem cobranças, com a padrão na frente. */
export function useChargeAccounts() {
  const query = useAccounts(usePerms().can('financial.access'));
  const accounts = (query.data ?? []).filter((account) => account.chargeEnabled && account.isActive);
  return { query, accounts, main: accounts.find((account) => account.isDefault) ?? accounts[0] };
}

const infoQuery = (accountId: string) => ({
  queryKey: ['financial', 'accounts', accountId, 'charges'],
  queryFn: ({ signal }: { signal: AbortSignal }) =>
    api.get<ChargeAccountInfo>(`/financial/accounts/${accountId}/charge-provider`, undefined, { signal }),
  staleTime: 300_000,
});

/** O que a conta oferece e os padrões dela. */
export const useChargeAccountInfo = (accountId: string | undefined) =>
  useQuery({ ...infoQuery(accountId ?? ''), enabled: !!accountId });

export interface ChargeFilters {
  q: string;
  status: string | null;
  billingType: string | null;
  period: ChargePeriod;
  source: string | null;
  /** Só as emitidas pela própria pessoa ou a partir dos lançamentos dela. */
  mine: boolean;
}

const PAGE_SIZE = 30;
/** Enquanto as cobranças ainda estão chegando, a tela busca de novo, no mesmo passo do web. */
const pollWhile = (syncing: boolean | undefined) => (syncing ? 15_000 : false);

/** Cobranças da conta, da emissão mais nova para a mais antiga. A API pagina por número; aqui ele faz as vezes do cursor. */
export function useCharges(
  accountId: string,
  { q, status, billingType, period, source, mine }: ChargeFilters,
) {
  const query = {
    accountId,
    ...periodRange(period, useToday()),
    q,
    status,
    billingType,
    source,
    mine: mine || undefined,
    sort: 'created',
    dir: 'desc',
    pageSize: PAGE_SIZE,
  };
  return useCursorList<Charge, ChargesPage & { nextCursor: string | null }>({
    queryKey: ['financial', 'charges', 'list', query],
    fetchPage: async (cursor, signal) => {
      const page = Number(cursor ?? 1);
      const result = await charges.get<ChargesPage>('', { ...query, page }, signal);
      return { ...result, nextCursor: page * PAGE_SIZE < result.total ? String(page + 1) : null };
    },
    refetchInterval: (first) => pollWhile(first?.mirror?.problem === 'BUSY'),
  });
}

/**
 * O servidor guarda cada leitura por um minuto. Ao puxar a tela, pede uma leitura nova do período à vista antes de buscar de
 * novo; se ela falhar, a busca seguinte mostra o motivo. Se ela só não conseguiu sincronizar, a busca seguinte traz o que já
 * estava guardado, sem dizer isso: o motivo passa daqui para a lista.
 */
export async function refreshCharges(
  client: QueryClient,
  accountId: string,
  range: { from?: string; to?: string },
) {
  const fresh = await charges
    .get<{ mirror?: ChargeMirror | null }>('/summary', { accountId, ...range, fresh: true })
    .catch(() => undefined);
  await client.refetchQueries({ queryKey: ['financial', 'charges'], type: 'active' });
  const mirror = fresh?.mirror;
  if (!mirror?.problem) return;
  client.setQueriesData<InfiniteData<ChargesPage>>(
    { queryKey: ['financial', 'charges', 'list'], type: 'active' },
    (data) =>
      data && {
        ...data,
        pages: data.pages.map((page) =>
          page.mirror?.syncedAt === mirror.syncedAt ? { ...page, mirror } : page,
        ),
      },
  );
}

// ---------------------------------------------------------------- uma cobrança

export const chargeKey = (accountId: string, id: string) => ['financial', 'charges', 'item', accountId, id];

export const fromRow = (charge: Charge): ChargeDetail => ({
  charge,
  customer: null,
  history: null,
  items: null,
  links: { view: charge.invoiceUrl, pdf: charge.bankSlipUrl },
  carnet: null,
});

/** Contas sem consulta por cobrança: procura na listagem, primeiro no vencimento que a tela já conhece. */
async function findCharge(
  accountId: string,
  id: string,
  dueDate: string | null | undefined,
  signal: AbortSignal,
) {
  for (const range of dueDate ? [{ from: dueDate, to: dueDate }, {}] : [{}])
    for (let page = 1, pages = 1; page <= pages; page++) {
      const query = { accountId, ...range, page, pageSize: 100, fresh: page === 1 || undefined };
      const { items, total } = await charges.get<ChargesPage>('', query, signal);
      const found = items.find((charge) => charge.id === id);
      if (found) return found;
      pages = Math.ceil(total / 100);
    }
  throw new ApiError(404, 'NOT_FOUND', 'Cobrança não encontrada.');
}

/** Boleto, link de pagamento ou parcela. */
export function useCharge(accountId: string, id: string) {
  const client = useQueryClient();
  const key = chargeKey(accountId, id);
  return useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const known = client.getQueryData<ChargeDetail>(key)?.charge;
      if (!hasPanel(await client.fetchQuery(infoQuery(accountId))))
        return fromRow(await findCharge(accountId, id, known?.dueDate, signal));
      const detail = await charges.get<ChargeDetail>(
        `/${encodeURIComponent(id)}/detail`,
        { accountId },
        signal,
      );
      // O detalhe não traz o contato do Orvya; a linha de onde a pessoa veio, sim.
      return {
        ...detail,
        charge: { ...detail.charge, contactId: detail.charge.contactId ?? known?.contactId ?? null },
      };
    },
  });
}

export const useCarnet = (accountId: string, id: string) =>
  useQuery({
    queryKey: ['financial', 'charges', 'carnet', accountId, id],
    queryFn: ({ signal }) =>
      charges.get<CarnetDetail>(`/carnets/${encodeURIComponent(id)}`, { accountId }, signal),
  });

const chargeHref = (accountId: string, id: string, carnet = false) =>
  `/cobrancas/${encodeURIComponent(id)}?conta=${encodeURIComponent(accountId)}${carnet ? '&tipo=carne' : ''}` as Href;

export const carnetHref = (accountId: string, id: string) => chargeHref(accountId, id, true);

/** Endereço da cobrança, já com o que a lista sabe dela para a tela mostrar enquanto os dados completos chegam. */
export function useChargeHref(accountId: string) {
  const client = useQueryClient();
  return (charge: Charge): Href => {
    if (charge.carnet) return carnetHref(accountId, charge.carnet.id);
    // `updatedAt: 0`: serve para mostrar na hora, e a tela busca a versão atual assim que abre.
    client.setQueryData(chargeKey(accountId, charge.id), fromRow(charge), { updatedAt: 0 });
    return chargeHref(accountId, charge.id);
  };
}

export interface ChargeSource {
  entryId: string;
  billId: string | null;
  pix: string | null;
  /** Linha digitável. */
  line: string | null;
}

/** Lançamento que gerou a cobrança, ou o da fatura que a gerou. Sem as faturas no plano, procura pelo nome do pagador. */
async function sourceEntry(
  accountId: string,
  { id, origin, originId, customerName }: Charge,
  bills: boolean,
  signal: AbortSignal,
): Promise<Entry | null | undefined> {
  const entry = (entryId: string) => api.get<Entry>(`/financial/entries/${entryId}`, undefined, { signal });
  if (originId && origin === 'entry') return entry(originId);
  if (originId && bills) {
    const bill = await api.get<BillDetail>(`/financial/bills/${originId}`, undefined, { signal });
    return bill.entry && entry(bill.entry.id);
  }
  const { items } = await api.get<{ items: Entry[] }>(
    '/financial/entries',
    { accountId, direction: 'IN', q: customerName, limit: 200 },
    { signal },
  );
  return items.find((item) => item.chargeExternalId === id);
}

/**
 * Registro que gerou a cobrança. Os códigos de pagamento ficam no lançamento: as rotas de cobranças não os trazem, e por isso
 * uma cobrança avulsa só tem o link e o boleto em PDF.
 */
export function useChargeSource(accountId: string, charge: Charge) {
  const bills = usePerms().feature('financial');
  return useQuery({
    queryKey: ['financial', 'entries', 'by-charge', accountId, charge.id, charge.dueDate],
    queryFn: async ({ signal }): Promise<ChargeSource | null> => {
      const entry = await sourceEntry(accountId, charge, bills, signal);
      // O lançamento pode já ter outra cobrança no lugar desta.
      if (entry?.chargeExternalId !== charge.id) return null;
      return { entryId: entry.id, billId: entry.billId, ...codesOf(entry, charge, Date.now()) };
    },
    enabled: !!charge.origin,
  });
}

export const useContactCharges = (contactId: string) =>
  useQuery({
    queryKey: ['financial', 'charges', 'by-contact', contactId],
    queryFn: ({ signal }) =>
      charges.get<ContactCharges>(`/contacts/${encodeURIComponent(contactId)}`, {}, signal),
    refetchInterval: ({ state }) =>
      pollWhile(state.data?.accounts.some(({ mirror }) => mirror?.problem === 'BUSY')),
  });
