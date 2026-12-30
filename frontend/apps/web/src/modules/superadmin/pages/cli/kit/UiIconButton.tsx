import type { ComponentPropsWithoutRef } from 'react';
import type { TooltipPosition } from '../lib/tooltip';
import { Tip } from './Tip';

/** Botão só com o ícone, com a dica. `label` é o nome para o leitor de tela; `tip`, a dica, quando ela não é o próprio nome. */
export function UiIconButton({
  label,
  tip = label,
  side = 'bottom',
  ...rest
}: Omit<ComponentPropsWithoutRef<'button'>, 'aria-label' | 'className' | 'type'> & {
  label: string;
  tip?: string;
  side?: TooltipPosition;
}) {
  return (
    <Tip text={tip} side={side}>
      <button {...rest} type="button" className="ods-icon-button" aria-label={label} />
    </Tip>
  );
}
