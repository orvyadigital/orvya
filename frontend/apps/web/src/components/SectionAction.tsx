import type { ComponentProps } from 'react';
import { CircleIconButton, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';

/**
 * Ação no cabeçalho de uma seção (editar, adicionar ou sincronizar), com o nome da ação na dica e no rótulo acessível: o
 * `CircleIconButton`. A margem vertical negativa mantém a altura do cabeçalho. `spinning` gira o ícone enquanto a ação
 * está em andamento.
 */
export function SectionAction({
  icon = 'edit',
  spinning,
  className,
  ...props
}: Omit<ComponentProps<typeof CircleIconButton>, 'children' | 'plain' | 'size'> & {
  icon?: 'plus' | 'edit' | 'sync-alt';
  spinning?: boolean;
}) {
  return (
    <CircleIconButton {...props} className={cn('-my-2', className)}>
      <Icon name={icon} aria-hidden className={cn(spinning && 'animate-spin motion-reduce:animate-none')} />
    </CircleIconButton>
  );
}
