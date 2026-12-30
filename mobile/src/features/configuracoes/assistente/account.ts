import { queryOptions, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useToast } from '@/components/Toast';
import { STATUS_KEY } from '@/features/assistente/status';
import type { AssistantCredits, AssistantFeature, StatusResponse } from '@/features/assistente/types';
import { api } from '@/lib/api';

/** Preferências do Orvya IA no escritório e o saldo do mês (GET /captain/account). */
export interface AssistantAccount {
  available: boolean;
  /** Preparado para responder. */
  ready: boolean;
  features: Record<AssistantFeature, boolean>;
  members: 'ALL' | 'ADMINS';
  /** Teto do próprio escritório por mês; `null`, sem teto. */
  monthlyCreditLimit: number | null;
  usage: AssistantCredits & {
    /** 'AAAA-MM', no calendário de Brasília. */
    month: string;
    /** Respostas do mês. */
    actions: number;
    /** Créditos do mês antes do teto do escritório. */
    planCredits: number;
  };
}

/** Consumo do mês (GET /captain/usage). Sem uso, `byFeature` chega como lista vazia. */
export interface AssistantUsage {
  byFeature: Partial<Record<string, number>>;
  byUser: { userId: string; name: string; credits: number }[];
  /** Pedidos que falharam: não gastam créditos. */
  failed: number;
}

export const accountQuery = queryOptions({
  queryKey: ['captain', 'account'],
  queryFn: ({ signal }) => api.get<AssistantAccount>('/captain/account', undefined, { signal }),
});

export const usageQuery = queryOptions({
  queryKey: ['captain', 'usage'],
  queryFn: ({ signal }) => api.get<AssistantUsage>('/captain/usage', undefined, { signal }),
});

export const legalBaseQuery = queryOptions({
  queryKey: ['captain', 'legal-base'],
  queryFn: ({ signal }) =>
    api.get<{ legalBase: { version: number; baseDate: string } | null }>('/captain/legal-base', undefined, {
      signal,
    }),
  select: ({ legalBase }) => legalBase,
});

/** O escritório tem o Orvya IA, mesmo com todas as funções desligadas: só então as configurações dele aparecem. */
export const useAssistantAvailable = () =>
  useQuery({
    queryKey: STATUS_KEY,
    queryFn: ({ signal }) => api.get<StatusResponse>('/captain/status', undefined, { signal }),
    select: (status) => status.available,
    staleTime: 60_000,
    retry: false,
  });

/** Funções do Orvya IA, com os textos do web, sem os que falam de plano e de respostas avulsas. */
export const FEATURES: { key: AssistantFeature; label: string; hint: string }[] = [
  {
    key: 'editor',
    label: 'Botão Orvya IA nos textos',
    hint: 'Linguagem simples, mais formal, mais curto, corrigir e traduzir.',
  },
  {
    key: 'publications',
    label: 'Publicações',
    hint: 'Resumo, providência e prazo sugerido com os feriados do escritório.',
  },
  {
    key: 'triage',
    label: 'Triagem automática das publicações',
    hint: 'Cada publicação que chega é lida sozinha: urgência, resumo e prazo calculado, para conferir. Para quando acabam os créditos do mês que ela pode usar, somando o chat e os outros usos, e volta no dia 1º. Publicação com mais de 3 dias não é lida sozinha: use o botão na página dela.',
  },
  { key: 'matters', label: 'Processos', hint: 'Resumo, situação atual, linha do tempo e próximos passos.' },
  {
    key: 'copilot',
    label: 'Orvya IA',
    hint: 'Perguntar ao Orvya IA sobre prazos, processos, publicações, clientes e financeiro.',
  },
  {
    key: 'research',
    label: 'Pesquisa em fontes oficiais',
    hint: 'No chat, o Orvya IA pesquisa jurisprudência e leis em sites de tribunais, do governo e do Legislativo, com o link de cada fonte.',
  },
  {
    key: 'knowledge',
    label: 'Base de conhecimento',
    hint: 'O Orvya IA aprende com os documentos do escritório e responde pelas perguntas que a equipe aprovou.',
  },
  {
    key: 'whatsapp',
    label: 'Conversas do WhatsApp',
    hint: 'Sugere respostas ou responde sozinho, como cada número escolher em Integrações. Sozinho, o cliente recebe o que está na base do assistente do número: use um assistente só com o que pode ser dito a qualquer pessoa.',
  },
];

/** Onde os créditos foram gastos, na ordem do web. */
export const USAGE_FEATURES = [
  { key: 'EDITOR', label: 'Textos' },
  { key: 'PUBLICATIONS', label: 'Publicações' },
  { key: 'MATTERS', label: 'Processos' },
  { key: 'COPILOT', label: 'Perguntas' },
  { key: 'KNOWLEDGE', label: 'Base de conhecimento' },
  { key: 'WHATSAPP', label: 'WhatsApp' },
];

/** '2026-12' → '12/2026' */
export const monthText = (month: string) => month.split('-').reverse().join('/');

type AccountChange = Partial<Pick<AssistantAccount, 'members' | 'monthlyCreditLimit'>> & {
  features?: Partial<AssistantAccount['features']>;
};

/** Grava uma preferência e avisa. Devolve se o servidor aceitou. */
export type SaveAccount = (change: AccountChange, done: string) => Promise<boolean>;

/**
 * Preferências do Orvya IA, já com as mudanças que ainda estão a caminho do servidor: a chave troca na hora, e uma
 * recusa a devolve ao que está gravado. As mudanças seguem uma de cada vez, na ordem dos toques.
 */
export function useAccount() {
  const client = useQueryClient();
  const toast = useToast();
  const { data, error, isPending, refetch } = useQuery(accountQuery);
  const [pending, setPending] = useState<AccountChange[]>([]);
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const save: SaveAccount = async (change, done) => {
    setPending((current) => [...current, change]);
    const request = queue.current.then(() => api.put<AssistantAccount>('/captain/account', change));
    queue.current = request.catch(() => undefined);
    try {
      client.setQueryData(accountQuery.queryKey, await request);
      // A situação do Orvya IA liga e desliga os botões dele no app inteiro.
      void client.invalidateQueries({ queryKey: STATUS_KEY });
      toast.success(done);
      return true;
    } catch (error) {
      toast.error(error);
      return false;
    } finally {
      setPending((current) => current.filter((other) => other !== change));
    }
  };

  return { query: { data: data && pending.reduce(apply, data), error, isPending, refetch }, save };
}

const apply = (account: AssistantAccount, { features, ...change }: AccountChange): AssistantAccount => ({
  ...account,
  ...change,
  features: { ...account.features, ...features },
});
