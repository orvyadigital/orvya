import { useOdsFilters } from '../ui';

/** Os filtros de Cobranças no endereço, com os nomes do ODSign: outras páginas apontam para cá com eles. */
export const useBillingFilters = () =>
  useOdsFilters([
    'status',
    'account',
    'q',
    'period',
    'sub_q',
    'sub_view',
    'sub_page',
    'usage_view',
    'usage_q',
    'usage_page',
  ] as const);
export type BillingFilters = ReturnType<typeof useBillingFilters>;

/** O valor que é o padrão de lá não conta como filtro. */
export const unless = (value: string, fallback: string) => (value === fallback ? '' : value);
