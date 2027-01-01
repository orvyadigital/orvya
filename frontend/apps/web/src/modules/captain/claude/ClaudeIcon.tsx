import { BrandIcon } from '@/components/BrandIcon';

/** Símbolo oficial do Claude, o arquivo da própria Anthropic (claude.ai/favicon.svg), em preto ou, no tema escuro, em branco (BrandIcon). */
export const ClaudeIcon = (props: { size?: number; className?: string }) => (
  <BrandIcon file="claude.svg" {...props} />
);
