import type { ReactNode } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { ACTIVITY_TYPE_LABEL, formatCnj } from '@orvya/shared';
import { Dropdown, Icon, CircleIconButton } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { ActivityTypeIcon } from '@/components/ActivityTypeIcon';
import { date, todayIso } from '@/lib/format';
import {
  activitySchedule,
  responsibleName,
  whenLabel,
  type Activity,
  type Perms,
} from '@/modules/activities/api';
import { PriorityFlag, priorityText } from '@/modules/activities/PriorityFlag';
import { ResponsibleAvatar } from '@/modules/activities/ResponsibleAvatar';
import { TagDot } from '@/modules/tags/TagChips';
import { canMoveTo, type Stage } from './api';

/** Quem está vendo o quadro e o que o cartão precisa para mostrar pessoas. */
export interface People {
  meId: string;
  name: (id?: string | null) => string;
}

const dayAfter = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Data do cartão: "Hoje", "Amanhã" e "Ontem" no lugar do dia, com o horário quando houver. */
export function dueLabel(a: Activity, today = todayIso()) {
  const { day } = activitySchedule(a);
  if (!day) return 'Sem data';
  const near = { [today]: 'Hoje', [dayAfter(today, 1)]: 'Amanhã', [dayAfter(today, -1)]: 'Ontem' }[day];
  return near ? whenLabel(a).replace(date(day), near) : whenLabel(a);
}

function Line({ icon, className, children }: { icon: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={cn('flex min-w-0 items-center gap-2 text-sm text-foreground/85', className)}>
      <span aria-hidden className="inline-flex size-5 shrink-0 items-center justify-center">
        {icon}
      </span>
      <span className="min-w-0 truncate">{children}</span>
    </div>
  );
}

/** Dados do cartão, os mesmos no quadro e na cópia que acompanha o ponteiro. */
function CardLines({ activity: a, people }: { activity: Activity; people: People }) {
  const link = a.matter
    ? a.matter.title || (a.matter.cnjNumber ? formatCnj(a.matter.cnjNumber) : '')
    : (a.consultation?.subject ?? a.contact?.name);
  return (
    <div className="mt-2 flex flex-col gap-1.5">
      <Line icon={<ActivityTypeIcon type={a.type} size="sm" />}>{ACTIVITY_TYPE_LABEL[a.type]}</Line>
      <Line
        icon={<Icon name={a.overdue ? 'exclamation-triangle' : 'calendar-alt'} size="sm" />}
        className={a.overdue ? 'text-destructive' : undefined}
      >
        {dueLabel(a)}
        {a.overdue && <span className="sr-only"> (atrasada)</span>}
      </Line>
      {link && (
        <Line
          icon={<Icon name={a.matter ? 'folder' : a.consultation ? 'user-calendar' : 'user'} size="sm" />}
        >
          {link}
        </Line>
      )}
      {a.priority > 0 && (
        <Line icon={<PriorityFlag value={a.priority} size="sm" />}>{priorityText(a.priority)}</Line>
      )}
      <Line icon={<ResponsibleAvatar activity={a} name={people.name} meId={people.meId} size="sm" />}>
        {responsibleName(a, people.name)}
      </Line>
    </div>
  );
}

const surface = 'group/card relative rounded-xl border border-border bg-card p-3 text-card-foreground';

/** Cópia do cartão sob o ponteiro durante o arraste. */
export function CardGhost({ activity, people }: { activity: Activity; people: People }) {
  return (
    <div className={cn(surface, 'cursor-grabbing shadow-lg')}>
      <div className="line-clamp-3 text-sm font-semibold [overflow-wrap:anywhere] text-primary-text">
        {activity.title}
      </div>
      <CardLines activity={activity} people={people} />
    </div>
  );
}

/**
 * Cartão do quadro. Arrasta-se por qualquer ponto dele; o menu traz as mesmas mudanças de status, para o teclado e o
 * leitor de tela.
 */
export function BoardCard({
  activity: a,
  stage,
  stages,
  permissions,
  people,
  onOpen,
  onMove,
}: {
  activity: Activity;
  stage: Stage;
  stages: Stage[];
  permissions: Perms;
  people: People;
  onOpen: () => void;
  onMove: (to: Stage) => void;
}) {
  const movable = stages.some((to) => to.id !== stage.id && canMoveTo(a, permissions, to));
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: a.id, disabled: !movable });
  return (
    <li
      ref={setNodeRef}
      {...listeners}
      data-activity={a.id}
      className={cn(
        surface,
        'list-none transition-[border-color,box-shadow] hover:border-foreground/30 hover:shadow-sm',
        movable && 'cursor-grab touch-manipulation select-none',
        isDragging && 'opacity-40',
      )}
    >
      <div className="flex items-start gap-1">
        <button
          type="button"
          onClick={onOpen}
          className={cn(
            'activity-title line-clamp-3 min-w-0 flex-1 cursor-pointer border-0 bg-transparent p-0 text-left text-sm font-semibold [overflow-wrap:anywhere] text-primary-text hover:underline',
            a.status !== 'OPEN' && 'text-muted-foreground line-through',
          )}
        >
          {a.title}
        </button>
        {/* O menu abre fora do cartão, mas os eventos dele sobem até aqui: sem isto, clicar nele começaria um arraste. */}
        <span
          className="shrink-0"
          onMouseDown={(event) => event.stopPropagation()}
          onTouchStart={(event) => event.stopPropagation()}
        >
          <Dropdown
            align="end"
            trigger={(props) => (
              <CircleIconButton
                {...props}
                label={`Ações de ${a.title}`}
                size="icon-xs"
                className="-mt-0.5 -mr-1 shrink-0 opacity-0 group-has-focus-visible/card:opacity-100 group-hover/card:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
              >
                <Icon name="ellipsis-v" />
              </CircleIconButton>
            )}
            items={[
              { label: 'Abrir', icon: <Icon name="eye" />, onClick: onOpen },
              { group: 'Mover para', hidden: !movable },
              ...stages.map((to) => ({
                label: `Mover para ${to.name}`,
                icon: <TagDot color={to.color} />,
                hidden: !movable || to.id === stage.id || !canMoveTo(a, permissions, to),
                onClick: () => onMove(to),
              })),
            ]}
          />
        </span>
      </div>
      <CardLines activity={a} people={people} />
    </li>
  );
}
