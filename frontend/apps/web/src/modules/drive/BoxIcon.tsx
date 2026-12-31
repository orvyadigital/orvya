import { BrandIcon } from '@/components/BrandIcon';

/** Ícone oficial do Box, sem alteração de cor nem de forma (só o tamanho). */
export const BoxIcon = (props: { size?: number; className?: string }) => (
  <BrandIcon file="box.svg" {...props} />
);
