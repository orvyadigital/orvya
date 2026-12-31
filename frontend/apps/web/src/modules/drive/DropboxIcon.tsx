import { BrandIcon } from '@/components/BrandIcon';

/** Ícone oficial do Dropbox, sem alteração de cor nem de forma (só o tamanho). */
export const DropboxIcon = (props: { size?: number; className?: string }) => (
  <BrandIcon file="dropbox.svg" {...props} />
);
