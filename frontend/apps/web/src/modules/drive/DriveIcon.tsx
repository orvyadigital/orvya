import { BrandIcon } from '@/components/BrandIcon';

/** Ícone oficial do Google Drive, sem alteração de cor nem de forma (só o tamanho). */
export const DriveIcon = (props: { size?: number; className?: string }) => (
  <BrandIcon file="google-drive.png" {...props} />
);
