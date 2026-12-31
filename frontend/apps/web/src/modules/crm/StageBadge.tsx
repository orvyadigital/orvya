import { cn } from '@orvya/ui/lib/utils';
import { TagDot } from '@/modules/tags/TagChips';
import type { Stage } from './api';

/** Situação da atividade (31/12/2026, pedido do dono): a bolinha na cor dela e o nome, sem fundo nem contorno. */
export function StatusLabel({ name, color, className }: { name: string; color: string; className?: string }) {
  return (
    <span
      data-slot="status-label"
      className={cn(
        'inline-flex max-w-full min-w-0 items-center gap-2 text-sm font-normal text-foreground/85',
        className,
      )}
    >
      <TagDot color={color} />
      <span className="truncate">{name}</span>
    </span>
  );
}

/** O status do quadro, na cor escolhida para ele. */
export const StageBadge = ({ stage, className }: { stage: Stage; className?: string }) => (
  <StatusLabel name={stage.name} color={stage.color} className={className} />
);
