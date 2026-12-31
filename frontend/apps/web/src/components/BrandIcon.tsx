import { cn } from '@orvya/ui/lib/utils';

/** Logo oficial de uma marca (public/brand/integrations), sem alteração de forma. Fica sempre ao lado do nome dela. */
export function BrandIcon({
  file,
  size = 16,
  className,
}: {
  file: string;
  size?: number;
  className?: string;
}) {
  return (
    <img
      src={`/brand/integrations/${file}`}
      alt=""
      width={size}
      height={size}
      className={cn('shrink-0 object-contain', className)}
    />
  );
}
