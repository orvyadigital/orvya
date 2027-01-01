import type { ReactNode } from 'react';
import { CopyButton } from '@orvya/ui';

/** Valor para cadastrar em outro lugar (endereço de retorno, código), com o botão de copiar. `hidden`: copia sem mostrar. */
export function CopyValue({
  label,
  value,
  hidden,
  extra,
}: {
  label: string;
  value: string | null | undefined;
  hidden?: boolean;
  extra?: ReactNode;
}) {
  if (!value) return null;
  return (
    <div className="min-w-0 text-sm">
      <p className="m-0 text-xs text-muted-foreground">{label}</p>
      <p className="m-0 mt-0.5 flex items-center gap-2.5">
        <span className="min-w-0 font-medium break-all">{hidden ? '••••••••' : value}</span>
        <CopyButton iconOnly text={value} label={`Copiar: ${label}`} />
        {extra}
      </p>
    </div>
  );
}
