import { cn } from '@orvya/ui/lib/utils';

/** Marcas de IA, sempre em preto e, no tema escuro, em branco (01/01/2027, pedido do dono). */
const BLACK = new Set(['claude.svg', 'chatgpt.svg']);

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
      className={cn('shrink-0 object-contain', BLACK.has(file) && 'brightness-0 dark:invert', className)}
    />
  );
}
