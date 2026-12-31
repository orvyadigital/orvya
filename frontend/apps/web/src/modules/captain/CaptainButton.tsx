import { Button, type ButtonProps } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { AssistantMark } from './brand';

/**
 * Botão do Orvya IA (30/12/2026, pedido do dono): pílula compacta com a marca, o texto e a borda em degradê
 * (`.captain-ask`, em styles/captain.css). Trabalhando, o indicador de carregamento fica no lugar da marca.
 */
export function CaptainButton({
  className,
  children,
  loading,
  ...props
}: Omit<ButtonProps, 'variant' | 'size' | 'icon' | 'iconRight' | 'asChild'>) {
  return (
    <Button {...props} variant="link" size="xs" loading={loading} className={cn('captain-ask', className)}>
      {!loading && <AssistantMark />}
      {children}
    </Button>
  );
}
