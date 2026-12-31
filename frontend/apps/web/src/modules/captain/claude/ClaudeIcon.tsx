import { cn } from '@orvya/ui/lib/utils';

/** Símbolo oficial do Claude, o arquivo da própria Anthropic (claude.ai/favicon.svg), na cor da marca nos dois temas. */
export function ClaudeIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/brand/integrations/claude.svg"
      alt=""
      width={size}
      height={size}
      className={cn('shrink-0 object-contain', className)}
    />
  );
}
