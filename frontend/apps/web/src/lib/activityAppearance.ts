import type { ActivityType } from '@orvya/shared';

/** Tipos de atividade no plural, nos filtros da agenda e nos gráficos. */
export const TYPE_PLURAL: Record<ActivityType, string> = {
  TASK: 'Tarefas',
  EVENT: 'Eventos',
  DEADLINE: 'Prazos',
  HEARING: 'Audiências',
  RECORD: 'Registros',
};

/**
 * Cor de cada tipo (faixa, fundo claro na agenda, cartões e gráficos): tarefa em roxo, evento em ciano, prazo em magenta e
 * audiência em Marinho (tons claros no tema escuro, definidos em styles/shadcn.css). Nenhuma repete a cor de um status, como o
 * verde de concluída e o vermelho de atraso (31/12/2026, pedido do dono).
 * Textos usam o tom com contraste adequado.
 */
export const TYPE_COLOR: Record<ActivityType, string> = {
  TASK: 'var(--activity-task)',
  EVENT: 'var(--activity-event)',
  DEADLINE: 'var(--activity-deadline)',
  HEARING: 'var(--activity-hearing)',
  RECORD: 'var(--muted-foreground)',
};
