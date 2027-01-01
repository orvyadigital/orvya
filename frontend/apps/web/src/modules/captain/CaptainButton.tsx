import { Button, type ButtonProps } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { AssistantMark } from './brand';

/**
 * Botão do Orvya IA, do Claude e do ChatGPT (01/01/2027, pedido do dono): o desenho dos botões do cabeçalho, como o "+",
 * sem borda e com o fundo cinza só no hover, com a marca e o texto. Trabalhando, o indicador de carregamento fica no lugar
 * da marca. Num link (`asChild`), a marca vai no filho.
 */
export function CaptainButton({
  className,
  children,
  loading,
  asChild,
  ...props
}: Omit<ButtonProps, 'variant' | 'size' | 'icon' | 'iconRight'>) {
  return (
    <Button
      {...props}
      variant="ghost"
      size="sm"
      loading={loading}
      asChild={asChild}
      className={cn('gap-1.5 text-foreground', className)}
    >
      {asChild ? (
        children
      ) : (
        <>
          {!loading && <AssistantMark />}
          {children}
        </>
      )}
    </Button>
  );
}
