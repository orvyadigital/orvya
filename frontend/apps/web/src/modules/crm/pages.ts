import type { ActivityType } from '@orvya/shared';

/** Página do CRM com um só tipo de atividade. Os textos seguem o gênero do nome ("Todos os prazos", "Todas as tarefas"). */
export interface CrmTypePage {
  type: ActivityType;
  /** Fim do endereço: /app/crm/{slug}. */
  slug: string;
  title: string;
  one: string;
  many: string;
  none: string;
  due: { all: string; today: string; overdue: string; upcoming: string };
}

const feminine = { all: 'Todas', overdue: 'Atrasadas', upcoming: 'Próximas' };
const masculine = { all: 'Todos', overdue: 'Atrasados', upcoming: 'Próximos' };

/** Na ordem do menu, depois da Caixa de entrada (29/12/2026, pedido do dono). */
export const CRM_PAGES: CrmTypePage[] = [
  {
    type: 'TASK',
    slug: 'tarefas',
    title: 'Tarefas',
    one: 'tarefa',
    many: 'tarefas',
    none: 'Nenhuma tarefa.',
    due: { ...feminine, today: 'Vencem hoje' },
  },
  {
    type: 'HEARING',
    slug: 'audiencias',
    title: 'Audiências',
    one: 'audiência',
    many: 'audiências',
    none: 'Nenhuma audiência.',
    due: { ...feminine, today: 'Hoje' },
  },
  {
    type: 'DEADLINE',
    slug: 'prazos',
    title: 'Prazos',
    one: 'prazo',
    many: 'prazos',
    none: 'Nenhum prazo.',
    due: { ...masculine, today: 'Vencem hoje' },
  },
  {
    type: 'EVENT',
    slug: 'eventos',
    title: 'Eventos',
    one: 'evento',
    many: 'eventos',
    none: 'Nenhum evento.',
    due: { ...masculine, today: 'Hoje' },
  },
];

/** O quadro com todos os tipos, em /app/crm: fora do menu desde 29/12/2026, o endereço continua valendo. */
export const ALL_ACTIVITIES: Omit<CrmTypePage, 'type' | 'slug'> = {
  title: 'CRM',
  one: 'atividade',
  many: 'atividades',
  none: 'Nenhuma atividade.',
  due: { ...feminine, today: 'Vencem hoje' },
};

export const countLabel = (total: number, { one, many }: Pick<CrmTypePage, 'one' | 'many'>) =>
  `${total.toLocaleString('pt-BR')} ${total === 1 ? one : many}`;

/** Subitens do CRM no menu. A Caixa de entrada só aparece a quem tem o WhatsApp. */
export const crmMenu = (inbox: { count: number; countLabel: string } | null) => [
  ...(inbox ? [{ to: '/app/crm/conversas', label: 'Caixa de entrada', ...inbox }] : []),
  ...CRM_PAGES.map(({ slug, title }) => ({ to: `/app/crm/${slug}`, label: title })),
];
