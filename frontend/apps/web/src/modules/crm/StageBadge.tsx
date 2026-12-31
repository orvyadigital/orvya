import { Badge } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { tagBadgeClass } from '@/modules/tags/api';
import type { Stage } from './api';

/** Selo do status, na cor escolhida para ele. */
export function StageBadge({ stage, className }: { stage: Stage; className?: string }) {
  return (
    <Badge
      tone="neutral"
      className={cn('max-w-full rounded-full font-semibold outline-0', tagBadgeClass(stage.color), className)}
    >
      <span className="truncate">{stage.name}</span>
    </Badge>
  );
}
