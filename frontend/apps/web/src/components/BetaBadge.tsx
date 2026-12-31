import { Badge } from '@orvya/ui';

/** Selo "Beta" ao lado de um nome: no menu e na marca do Orvya IA. */
export const BetaBadge = () => (
  <Badge
    tone="neutral"
    className="h-[18px] min-h-[18px] shrink-0 px-1.5 py-0.5 leading-[1.4px] text-foreground! [text-box:trim-both_cap_alphabetic]"
  >
    Beta
  </Badge>
);
