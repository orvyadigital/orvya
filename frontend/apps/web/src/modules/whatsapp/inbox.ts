import { useSearchParams } from 'react-router-dom';
import type { Box, ListFilters, ListSort, ListStatus, Summary } from './api';

/** O que a caixa de entrada mostra; fica no endereço, para voltar e compartilhar. */
export interface ListState {
  box: InboxBox;
  status: ListStatus;
  sort: ListSort;
  /** Etiqueta, pessoa, equipe ou número escolhido no lugar da caixa. */
  tagId: string;
  assignedToId: string;
  teamId: string;
  connectionId: string;
  q: string;
  /** Em tabela, na largura toda, no lugar da lista. */
  table: boolean;
}
export type InboxBox = Exclude<Box, 'ANY' | 'CLOSED'>;

export const BOXES: { value: InboxBox; label: string }[] = [
  { value: 'MINE', label: 'Minhas' },
  { value: 'MENTIONS', label: 'Menções' },
  { value: 'CREATED', label: 'Criadas por você' },
  { value: 'ALL', label: 'Todas' },
  { value: 'UNASSIGNED', label: 'Sem responsável' },
  { value: 'UNREAD', label: 'Não lidas' },
  { value: 'FAVORITES', label: 'Favoritas' },
  { value: 'PRIORITY', label: 'Prioridade' },
  { value: 'GROUPS', label: 'Grupos' },
];

export const STATUS: { value: ListStatus; label: string }[] = [
  { value: 'OPEN', label: 'Abertas' },
  { value: 'SNOOZED', label: 'Adiadas' },
  { value: 'CLOSED', label: 'Fechadas' },
];

export const SORTS: { value: ListSort; label: string }[] = [
  { value: 'RECENT', label: 'Mais recentes' },
  { value: 'OLDEST', label: 'Mais antigas' },
  { value: 'WAITING', label: 'Esperando há mais tempo' },
  { value: 'STARTED', label: 'Iniciadas por último' },
  { value: 'PRIORITY', label: 'Prioridade primeiro' },
];

const EMPTY: Partial<Record<InboxBox, string>> = {
  MINE: 'Nenhuma conversa com você',
  MENTIONS: 'Nenhuma nota menciona você',
  CREATED: 'Nenhuma conversa criada por você',
  UNASSIGNED: 'Nenhuma conversa sem responsável',
  UNREAD: 'Nenhuma conversa não lida',
  FAVORITES: 'Nenhuma conversa favorita',
  PRIORITY: 'Nenhuma conversa com prioridade',
  GROUPS: 'Nenhum grupo',
};

const NAMES = {
  box: 'caixa',
  status: 'situacao',
  sort: 'ordem',
  tagId: 'lista',
  assignedToId: 'pessoa',
  teamId: 'equipe',
  connectionId: 'numero',
  q: 'q',
} as const;
const DEFAULTS = { box: 'ALL', status: 'OPEN', sort: 'RECENT' } as const;

const known = <T extends string>(list: { value: T }[], value: string | null, fallback: T): T =>
  list.find((x) => x.value === value)?.value ?? fallback;

export function readState(params: URLSearchParams): ListState {
  const box = params.get('caixa');
  return {
    box: known(BOXES, box, DEFAULTS.box),
    // `caixa=CLOSED`: o endereço de quando as fechadas eram uma caixa.
    status: known(STATUS, params.get('situacao'), box === 'CLOSED' ? 'CLOSED' : DEFAULTS.status),
    sort: known(SORTS, params.get('ordem'), DEFAULTS.sort),
    tagId: params.get('lista') ?? '',
    assignedToId: params.get('pessoa') ?? '',
    teamId: params.get('equipe') ?? '',
    connectionId: params.get('numero') ?? '',
    q: params.get('q') ?? '',
    table: params.get('visao') === 'tabela',
  };
}

export function writeState(current: URLSearchParams, patch: Partial<ListState>): URLSearchParams {
  const next = new URLSearchParams(current);
  const state = { ...readState(current), ...patch };
  for (const [key, name] of Object.entries(NAMES)) {
    const value = state[key as keyof typeof NAMES];
    if (value && value !== DEFAULTS[key as keyof typeof DEFAULTS]) next.set(name, value);
    else next.delete(name);
  }
  if (state.table) next.set('visao', 'tabela');
  else next.delete('visao');
  return next;
}

export function useListState() {
  const [params, setParams] = useSearchParams();
  return {
    state: readState(params),
    search: params.toString() ? `?${params}` : '',
    setState: (patch: Partial<ListState>) =>
      setParams((current) => writeState(current, patch), { replace: true }),
  };
}

/** Cada item do painel é uma caixa inteira: escolher um tira os outros e a pesquisa. */
export const view = (chosen: Partial<ListState>): Partial<ListState> => ({
  box: 'ALL',
  tagId: '',
  assignedToId: '',
  teamId: '',
  connectionId: '',
  q: '',
  ...chosen,
});

export const filtersOf = (state: ListState): ListFilters => ({
  box: state.box,
  // Sem a situação, a pesquisa acha também a adiada.
  status: state.status === DEFAULTS.status ? undefined : state.status,
  sort: state.sort === DEFAULTS.sort ? undefined : state.sort,
  tagId: state.tagId || undefined,
  assignedToId: state.assignedToId || undefined,
  teamId: state.teamId || undefined,
  q: state.q || undefined,
  connectionId: state.connectionId || undefined,
});

const inBox = (state: ListState) =>
  !state.tagId && !state.assignedToId && !state.teamId && !state.connectionId;

/** Nome do que está escolhido, no alto da lista. */
export function titleOf(state: ListState, summary: Summary): string {
  const name = (list: { id: string; name: string }[] | undefined, id: string) =>
    list?.find((x) => x.id === id)?.name;
  return (
    (state.tagId && name(summary.lists, state.tagId)) ||
    (state.assignedToId && name(summary.people, state.assignedToId)) ||
    (state.teamId && name(summary.teams, state.teamId)) ||
    (state.connectionId && name(summary.connections, state.connectionId)) ||
    BOXES.find((b) => b.value === state.box)!.label
  );
}

/** Quantas abertas há no que está escolhido, quando o resumo sabe. */
export function countOf(state: ListState, summary: Summary): number | undefined {
  if (state.q) return undefined;
  if (inBox(state)) return summary.boxes?.[state.box];
  if (state.assignedToId) return summary.people?.find((p) => p.id === state.assignedToId)?.open;
  if (state.teamId) return summary.teams?.find((t) => t.id === state.teamId)?.open;
  return undefined;
}

export function emptyTitle(state: ListState): string {
  if (state.q) return 'Nenhuma conversa encontrada';
  if (state.status === 'SNOOZED') return 'Nenhuma conversa adiada';
  if (state.status === 'CLOSED') return 'Nenhuma conversa fechada';
  return (inBox(state) && EMPTY[state.box]) || 'Nenhuma conversa em aberto';
}
