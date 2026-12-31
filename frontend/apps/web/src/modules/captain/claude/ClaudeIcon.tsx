import { BrandIcon } from '@/components/BrandIcon';

/** Símbolo oficial do Claude, o arquivo da própria Anthropic (claude.ai/favicon.svg), na cor da marca nos dois temas. */
export const ClaudeIcon = (props: { size?: number; className?: string }) => (
  <BrandIcon file="claude.svg" {...props} />
);
