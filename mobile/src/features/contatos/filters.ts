import { CONTACT_NOTIFICATION_TYPE_LABEL } from '@orvya/shared';
import type { ViewChoice } from '@/features/visoes/ViewTabs';
import type { Query } from '@/lib/api';

/** Filtros da lista, com os nomes e os valores do web: as visões salvas guardam estes mesmos parâmetros. */
export interface ContactFilters {
  q: string;
  /** Só pessoas ou só empresas. */
  kind: string | null;
  isClient: string | null;
  notifications: string | null;
  notificationType: string | null;
  tagIds: string[];
  /** Sem WhatsApp, e-mail ou atendimento há tantos dias; `EVER`, nunca houve. */
  noInteraction: string | null;
  /** `<campo>:<asc|desc>`; vazio é por nome, a ordem da API. */
  sort: string | null;
  /** Cadastrados por mim: vem da visão "Meus contatos". */
  mine: boolean;
}

export const NO_FILTERS: ContactFilters = {
  q: '',
  kind: null,
  isClient: null,
  notifications: null,
  notificationType: null,
  tagIds: [],
  noInteraction: null,
  sort: null,
  mine: false,
};

export const KIND_OPTIONS = [
  { value: 'PERSON', label: 'Pessoas' },
  { value: 'COMPANY', label: 'Empresas' },
];
export const CLIENT_OPTIONS = [
  { value: 'true', label: 'Cliente' },
  { value: 'false', label: 'Contato' },
];
export const NOTIFICATION_OPTIONS = [
  { value: 'WITH', label: 'Com notificação' },
  { value: 'WITHOUT', label: 'Sem notificação' },
];
export const NOTIFICATION_TYPE_OPTIONS = Object.entries(CONTACT_NOTIFICATION_TYPE_LABEL).map(
  ([value, label]) => ({ value, label }),
);

export const NO_INTERACTION_OPTIONS = [
  { value: '30', label: 'Há 30 dias' },
  { value: '90', label: 'Há 90 dias' },
  { value: '180', label: 'Há 180 dias' },
  { value: 'EVER', label: 'Nunca houve' },
];
export const SORT_OPTIONS = [
  { value: 'lastInteractionAt:desc', label: 'Interação mais recente' },
  { value: 'lastInteractionAt:asc', label: 'Interação mais antiga' },
  { value: 'name:desc', label: 'Nome, de Z a A' },
];

export const DEFAULT_VIEWS: ViewChoice[] = [
  { id: 'all', name: 'Todos os contatos', params: {} },
  { id: 'mine', name: 'Meus contatos', params: { mine: 'true' } },
];

/** Filtros de uma visão, no lugar de todos os que estavam em vigor. */
export const filtersOf = (params: Record<string, string>): ContactFilters => ({
  q: params.q ?? '',
  kind: params.kind || null,
  isClient: params.isClient || null,
  notifications: params.notifications || null,
  notificationType: params.notificationType || null,
  tagIds: params.tagIds?.split(',').filter(Boolean) ?? [],
  noInteraction: params.noInteraction || null,
  sort: SORT_OPTIONS.some(({ value }) => value === params.sort) ? params.sort : null,
  mine: params.mine === 'true',
});

export const queryOf = ({ mine, ...filters }: ContactFilters): Query => ({ ...filters, mine: mine || null });

/** Filtros aplicados, com os textos do web, e o que muda ao tirar cada um. */
export function filterLabels(filters: ContactFilters, tagName: (id: string) => string) {
  const label = (options: { value: string; label: string }[], value: string) =>
    options.find((option) => option.value === value)?.label ?? value;
  const labels: { key: string; label: string; without: Partial<ContactFilters> }[] = [];
  if (filters.kind)
    labels.push({
      key: 'kind',
      label: `Pessoa ou empresa: ${label(KIND_OPTIONS, filters.kind)}`,
      without: { kind: null },
    });
  if (filters.isClient)
    labels.push({
      key: 'isClient',
      label: `Tipo: ${label(CLIENT_OPTIONS, filters.isClient)}`,
      without: { isClient: null },
    });
  if (filters.notifications)
    labels.push({
      key: 'notifications',
      label: `Notificações: ${label(NOTIFICATION_OPTIONS, filters.notifications)}`,
      without: { notifications: null },
    });
  if (filters.notificationType)
    labels.push({
      key: 'notificationType',
      label: `Tipo de notificação: ${label(NOTIFICATION_TYPE_OPTIONS, filters.notificationType)}`,
      without: { notificationType: null },
    });
  if (filters.tagIds.length)
    labels.push({
      key: 'tagIds',
      label: `Etiquetas: ${filters.tagIds.map(tagName).filter(Boolean).join(', ')}`,
      without: { tagIds: [] },
    });
  if (filters.noInteraction)
    labels.push({
      key: 'noInteraction',
      label: `Sem interação: ${label(NO_INTERACTION_OPTIONS, filters.noInteraction)}`,
      without: { noInteraction: null },
    });
  if (filters.sort)
    labels.push({
      key: 'sort',
      label: `Ordem: ${label(SORT_OPTIONS, filters.sort)}`,
      without: { sort: null },
    });
  return labels;
}
