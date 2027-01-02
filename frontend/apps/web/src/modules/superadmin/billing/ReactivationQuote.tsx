import { useQuery } from '@tanstack/react-query';
import { DescriptionList, Spinner } from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { api } from '@/lib/api';
import { date, money } from '@/lib/format';

interface Quote {
  value: string;
  cycle: 'MONTHLY' | 'YEARLY';
  dueDate: string | null;
  quoteToken: string;
}

/**
 * O que a reativação de um cancelado vai cobrar. Quem escolhe o preço é o servidor: no mesmo plano e ciclo, o contratado
 * ou negociado antes; em outro, o de tabela.
 */
export function useReactivationQuote(
  subscriptionId: string | undefined,
  choice: { planCode: string; cycle: 'MONTHLY' | 'YEARLY' },
  canceled: boolean,
) {
  return useQuery({
    queryKey: ['sa', 'reactivation-preview', subscriptionId, choice],
    queryFn: () => api.post<Quote>(`/superadmin/subscriptions/${subscriptionId}/reactivate/preview`, choice),
    enabled: canceled && !!subscriptionId && !!choice.planCode,
    retry: false,
    staleTime: 0,
  });
}

export function ReactivationQuote({ quote }: { quote: ReturnType<typeof useReactivationQuote> }) {
  if (quote.isError) return <ErrorCard error={quote.error} onRetry={quote.refetch} />;
  if (quote.isFetching) return <Spinner compact label="Calculando o valor da fatura…" />;
  if (!quote.data) return null;
  const { value, cycle, dueDate } = quote.data;
  return (
    <DescriptionList
      items={[
        [
          'Valor da nova fatura',
          Number(value) > 0 ? `${money(value)} por ${cycle === 'YEARLY' ? 'ano' : 'mês'}` : 'Sem cobrança',
        ],
        ['Vencimento', date(dueDate)],
      ]}
    />
  );
}
