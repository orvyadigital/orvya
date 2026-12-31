import { BrandIcon } from '@/components/BrandIcon';

/** Ícone oficial do OneDrive, da Microsoft, sem alteração de cor nem de forma (só o tamanho). */
export const OneDriveIcon = (props: { size?: number; className?: string }) => (
  <BrandIcon file="onedrive.svg" {...props} />
);
