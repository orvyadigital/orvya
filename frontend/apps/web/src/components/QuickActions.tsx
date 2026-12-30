import type { ReactNode } from 'react';
import { CircleIconButton, Icon } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';

/** A fila de botões redondos do que mais se faz com um registro: na prévia das listas e no cartão da ficha do contato. */
export const QuickActionBar = ({ children }: { children: ReactNode }) => (
  <div
    role="group"
    aria-label="Ações rápidas"
    className="grid grid-cols-[repeat(auto-fill,minmax(3.75rem,1fr))] gap-y-3"
  >
    {children}
  </div>
);

/** O nome da ação embaixo do botão redondo: ela se lê sem passar o mouse. Numa linha só: o que não cabe vira "…". */
export const Labeled = ({ text, children }: { text: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col items-center gap-1">
    {children}
    <span aria-hidden className="w-full truncate px-0.5 text-center text-xs leading-4 text-muted-foreground">
      {text}
    </span>
  </div>
);

export function QuickAction({
  icon,
  label,
  text,
  disabled,
  onClick,
}: {
  icon: IconName;
  /** Nome acessível, com a ação inteira. */
  label: string;
  text: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Labeled text={text}>
      <CircleIconButton label={label} disabled={disabled} onClick={onClick}>
        <Icon name={icon} />
      </CircleIconButton>
    </Labeled>
  );
}
