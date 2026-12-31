import { cn } from '@orvya/ui/lib/utils';

/** Ícone oficial do Google Drive, sem alteração de cor nem de forma (só o tamanho). */
export function DriveIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/brand/integrations/google-drive.png"
      alt=""
      width={size}
      height={size}
      className={cn('shrink-0 object-contain', className)}
    />
  );
}
