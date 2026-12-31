import { ACTIVITY_TYPES, type ActivityType } from '@orvya/shared';
import { FilterChecklist, FilterChoice, type FilterField } from '@orvya/ui';
import { TYPE_PLURAL } from '@/lib/activityAppearance';
import { useMe } from '@/lib/auth';
import { useMembers } from '@/lib/lookups';

const ROLE_OPTIONS = [
  { value: 'RESPONSIBLE', label: 'Responsáveis' },
  { value: 'PARTICIPANT', label: 'Envolvidos' },
  { value: 'CREATOR', label: 'Quem criou' },
];
const ROLES = ROLE_OPTIONS.map((o) => o.value);
const STATUS_OPTIONS = [
  { value: 'OPEN', label: 'A concluir' },
  { value: 'OVERDUE', label: 'Atrasadas' },
  { value: 'DONE', label: 'Concluídas' },
  { value: 'CANCELED', label: 'Canceladas' },
  { value: 'ALL', label: 'Todas' },
];
const STATUS_LABEL: Record<string, string> = Object.fromEntries(
  STATUS_OPTIONS.map((o) => [o.value, o.label]),
);

interface ActivityFilters {
  people: string[];
  roles: string[];
  types: ActivityType[];
  status: string;
}

/** Os filtros do endereço (`filters`); o que não é válido vale como nenhum. */
function readFilters(params: URLSearchParams, defaultStatus: string): ActivityFilters {
  try {
    const parsed = JSON.parse(params.get('filters') ?? 'null');
    if (
      parsed &&
      Array.isArray(parsed.people) &&
      parsed.people.length <= 200 &&
      parsed.people.every((id: unknown) => typeof id === 'string' && id.length <= 100) &&
      Array.isArray(parsed.roles) &&
      parsed.roles.every((role: string) => ROLES.includes(role)) &&
      Array.isArray(parsed.types) &&
      parsed.types.every((type: ActivityType) => (ACTIVITY_TYPES as readonly string[]).includes(type)) &&
      ['OPEN', 'DONE', 'CANCELED', 'ALL'].includes(parsed.status)
    )
      return parsed;
  } catch {
    /* URL inválida usa os filtros padrão. */
  }
  return { people: [], roles: ROLES, types: [...ACTIVITY_TYPES], status: defaultStatus };
}

/**
 * Pessoas, atribuição, situação e tipo das atividades, no calendário e em "Atividades de hoje" do Início (31/12/2026). Só o que foi
 * aplicado fica no endereço, e cada escolha vale na hora. "Atrasadas" não é uma situação guardada em `filters`: é `status=OVERDUE`.
 */
export function useActivityFilters({
  params,
  defaultStatus = 'OPEN',
  onChange,
}: {
  params: URLSearchParams;
  /** Situação sem nenhum filtro: as a concluir no calendário, todas em "Atividades de hoje". */
  defaultStatus?: 'OPEN' | 'ALL';
  /** O que muda no endereço (`filters` e `status`); `null` tira. */
  onChange: (patch: { filters?: string | null; status: string | null }) => void;
}) {
  const me = useMe();
  const { members } = useMembers();
  const { people, roles, types, status } = readFilters(params, defaultStatus);
  const overdue = params.get('status') === 'OVERDUE';
  const apply = (patch: Partial<ActivityFilters>) => {
    const next = { people, roles, types, status: overdue ? 'OVERDUE' : status, ...patch };
    const late = next.status === 'OVERDUE';
    onChange({
      filters: JSON.stringify({ ...next, status: late ? status : next.status }),
      status: late ? 'OVERDUE' : null,
    });
  };
  const activeMembers = members.filter((m) => m.status === 'ACTIVE');
  const peopleLabel =
    people.length === 1 && people[0] === me.user.id
      ? 'minhas atribuições'
      : people
          .map((id) =>
            id === me.user.id ? 'eu' : (members.find((m) => m.userId === id)?.name ?? 'pessoa removida'),
          )
          .join(', ');
  const typeLabel = types.map((t) => TYPE_PLURAL[t]).join(', ');
  // Tudo marcado é o mesmo que sem filtro: a lista aparece desmarcada, e desmarcar o último volta a mostrar tudo.
  const fields: FilterField[] = [
    {
      key: 'people',
      title: 'Pessoas',
      value: people.length ? peopleLabel : '',
      onClear: () => apply({ people: [], roles: ROLES }),
      children: (
        <FilterChecklist
          label="Pessoas"
          options={[...activeMembers]
            .sort((a, b) => Number(b.userId === me.user.id) - Number(a.userId === me.user.id))
            .map((m) => ({ value: m.userId, label: m.userId === me.user.id ? `${m.name} (eu)` : m.name }))}
          value={people}
          onChange={(next) => apply({ people: next })}
        />
      ),
    },
    {
      key: 'roles',
      title: 'Atribuição',
      value:
        roles.length < ROLES.length
          ? ROLE_OPTIONS.filter((o) => roles.includes(o.value))
              .map((o) => o.label)
              .join(', ')
          : '',
      onClear: () => apply({ roles: ROLES }),
      children: (
        <FilterChecklist
          label="Atribuição"
          options={ROLE_OPTIONS}
          value={roles.length < ROLES.length ? roles : []}
          onChange={(next) => apply({ roles: next.length ? next : ROLES })}
        />
      ),
    },
    {
      key: 'status',
      title: 'Situação',
      value: overdue ? STATUS_LABEL.OVERDUE : status === 'ALL' ? '' : (STATUS_LABEL[status] ?? status),
      onClear: () => (overdue ? onChange({ status: null }) : apply({ status: 'ALL' })),
      children: (
        <FilterChoice
          label="Situação"
          options={STATUS_OPTIONS}
          value={overdue ? 'OVERDUE' : status}
          onChange={(next) => apply({ status: next })}
        />
      ),
    },
    {
      key: 'types',
      title: 'Exibir',
      value: types.length < ACTIVITY_TYPES.length ? typeLabel : '',
      onClear: () => apply({ types: [...ACTIVITY_TYPES] }),
      children: (
        <FilterChecklist
          label="Tipos de atividade"
          options={ACTIVITY_TYPES.map((type) => ({ value: type, label: TYPE_PLURAL[type] }))}
          value={types.length < ACTIVITY_TYPES.length ? types : []}
          onChange={(next) => apply({ types: next.length ? (next as ActivityType[]) : [...ACTIVITY_TYPES] })}
        />
      ),
    },
  ];
  const custom =
    people.length > 0 ||
    roles.length < ROLES.length ||
    types.length < ACTIVITY_TYPES.length ||
    overdue ||
    status !== defaultStatus;
  return {
    people,
    types,
    /** A situação escolhida, com "Atrasadas". */
    status: overdue ? 'OVERDUE' : status,
    fields,
    apply,
    custom,
    onClear: custom ? () => onChange({ filters: null, status: null }) : undefined,
    /** Os mesmos filtros nos parâmetros da API. */
    query: {
      types: types.length && types.length < ACTIVITY_TYPES.length ? types.join(',') : undefined,
      status: overdue ? 'OVERDUE' : status === 'ALL' ? undefined : status,
      people: people.length ? people.join(',') : undefined,
      roles: people.length && roles.length < ROLES.length ? roles.join(',') : undefined,
    },
  };
}
