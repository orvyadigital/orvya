import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** Quantidades do menu de Contatos (`GET /contacts/segments`). */
export interface SegmentCounts {
  total: number;
  people: GroupCounts;
  companies: GroupCounts;
}
export interface GroupCounts {
  total: number;
  clients: number;
  contacts: number;
}

/** Segmento salvo: os filtros, a ordem e as colunas da lista, guardados com um nome (`/saved-views`). */
export interface SavedSegment {
  id: string;
  name: string;
  visibility: 'PERSONAL' | 'TEAM' | 'OFFICE';
  config: { params: Record<string, string> };
  canEdit: boolean;
  canDelete: boolean;
}

export const savedSegmentsKey = ['saved-views', 'CONTACTS'] as const;

export const useSavedSegments = (enabled = true) =>
  useQuery({
    queryKey: savedSegmentsKey,
    queryFn: ({ signal }) => api.get<SavedSegment[]>('/saved-views', { module: 'CONTACTS' }, { signal }),
    enabled,
  });

export const useSegmentCounts = () =>
  useQuery({
    queryKey: ['contacts', 'segments'],
    queryFn: ({ signal }) => api.get<SegmentCounts>('/contacts/segments', undefined, { signal }),
  });

/** O que um segmento guarda do endereço da lista. A pesquisa e a página ficam de fora. */
const SAVED_PARAMS = [
  'kind',
  'isClient',
  'notifications',
  'notificationType',
  'tagIds',
  'noInteraction',
  'mine',
  'sort',
  'cols',
];
export const segmentParams = (sp: URLSearchParams): Record<string, string> =>
  Object.fromEntries(SAVED_PARAMS.flatMap((key) => (sp.get(key) ? [[key, sp.get(key)!]] : [])));

export const sameParams = (a: Record<string, string>, b: Record<string, string>) =>
  SAVED_PARAMS.every((key) => (a[key] ?? '') === (b[key] ?? ''));

export const segmentHref = (params: Record<string, string> = {}) => {
  const query = new URLSearchParams(params).toString();
  return `/app/contacts${query ? `?${query}` : ''}`;
};
/** `view` diz qual segmento está aberto, mesmo depois de a pessoa mexer nos filtros. */
export const savedSegmentHref = (segment: SavedSegment) =>
  segmentHref({ ...segment.config.params, view: segment.id });

const KIND_TITLE: Record<string, string> = { PERSON: 'Pessoas', COMPANY: 'Empresas' };
/** Nome do segmento do menu, no cabeçalho da lista. */
export function segmentTitle(kind: string, isClient: string) {
  const role = isClient === 'true' ? 'Clientes' : isClient === 'false' ? 'Contatos' : '';
  const group = KIND_TITLE[kind];
  if (group) return role ? `${group}: ${role.toLowerCase()}` : group;
  return isClient === 'true' ? 'Clientes' : 'Todos os contatos';
}
