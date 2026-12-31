import { Badge, Dropdown, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import type { Activity, Perms } from '@/modules/activities/api';
import { tagBadgeClass } from '@/modules/tags/api';
import { TagDot } from '@/modules/tags/TagChips';
import { canMoveTo, stagePillClass, useStages, type Stage } from './api';
import { StageBadge } from './StageBadge';
import { useMoveActivity } from './useMoveActivity';

/** Status da atividade no painel dela: o mesmo do quadro, trocado por aqui. */
export function StageEditor({
  activity,
  stage,
  permissions,
  onMoved,
}: {
  activity: Pick<Activity, 'id' | 'type' | 'title' | 'status'>;
  stage: Stage;
  permissions: Perms;
  onMoved?: (to: Stage) => void;
}) {
  const editable = permissions.canEdit || permissions.canComplete;
  const stages = useStages();
  const move = useMoveActivity();
  if (!editable) return <StageBadge stage={stage} className={stagePillClass} />;
  return (
    <Dropdown
      trigger={(props) => (
        <Badge
          tone="neutral"
          className={cn('max-w-full outline-0', tagBadgeClass(stage.color), stagePillClass)}
          asChild
        >
          <button type="button" {...props} aria-label={`Alterar status (atual: ${stage.name})`}>
            <span className="truncate">{stage.name}</span>
            <Icon name="angle-down" />
          </button>
        </Badge>
      )}
      items={
        stages.data?.length
          ? stages.data.map((to) => ({
              label: to.name,
              icon: <TagDot color={to.color} />,
              disabled: to.id === stage.id || !canMoveTo(activity, permissions, to),
              onClick: () =>
                void move(activity, to).then((moved) => {
                  if (moved) onMoved?.(to);
                }),
            }))
          : [
              {
                label: stages.isError ? 'Não foi possível carregar os status' : 'Carregando…',
                disabled: true,
              },
            ]
      }
    />
  );
}
