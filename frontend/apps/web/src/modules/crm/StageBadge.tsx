import type { ReactNode } from 'react';
import { Badge } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { tagBadgeClass } from '@/modules/tags/api';
import type { Stage } from './api';

/** Selo do status, na cor escolhida para ele. */
export function StageBadge({
  stage,
  className,
  children,
}: {
  stage: Stage;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Badge
      tone="neutral"
      className={cn('max-w-full rounded-md font-semibold outline-0', tagBadgeClass(stage.color), className)}
    >
      <span className="truncate">{stage.name}</span>
      {children}
    </Badge>
  );
}
