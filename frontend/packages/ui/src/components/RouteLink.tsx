import {
  createContext,
  forwardRef,
  useContext,
  type AnchorHTMLAttributes,
  type ComponentType,
  type ReactNode,
  type Ref,
} from 'react';
import { ArrowLeft } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';

/** Componente de link do roteador do aplicativo (ex.: `Link` do react-router), recebido por `LinkProvider`. */
export type RouteLinkComponent = ComponentType<
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & {
    to: string;
    ref?: Ref<HTMLAnchorElement>;
    children?: ReactNode;
  }
>;

const LinkContext = createContext<RouteLinkComponent | null>(null);

/**
 * Liga os links do design system ao roteador do aplicativo, sem que `packages/ui` dependa dele. Sem provedor (testes
 * isolados, telas sem roteador), os links viram `<a href>` comuns.
 */
export function LinkProvider({
  component,
  children,
}: {
  component: RouteLinkComponent;
  children: ReactNode;
}) {
  return <LinkContext.Provider value={component}>{children}</LinkContext.Provider>;
}

/** Link de navegação interna: usa o roteador do aplicativo quando há `LinkProvider`. */
export const RouteLink = forwardRef<
  HTMLAnchorElement,
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & { to: string }
>(function RouteLink({ to, ...props }, ref) {
  const Component = useContext(LinkContext);
  if (Component) return <Component ref={ref} to={to} {...props} />;
  return <a ref={ref} href={to} {...props} />;
});

/**
 * Volta para a tela de cima (listagem ou área), acima do título da página (31/12/2026, pedido do dono): a seta e o nome
 * dessa tela (`label`), sem borda nem fundo; no hover, só o texto escurece. Os leitores de tela ouvem "Voltar para …".
 */
export function BackLink({ to, label, className }: { to: string; label: string; className?: string }) {
  return (
    <RouteLink
      to={to}
      data-slot="back-link"
      aria-label={`Voltar para ${label}`}
      className={cn(
        'mb-2 inline-flex min-h-(--control-h-sm) w-fit max-w-full items-center gap-2 rounded-sm text-sm text-muted-foreground no-underline transition-colors outline-none hover:text-foreground hover:no-underline focus-visible:ring-2 focus-visible:ring-ring/30 [&_:is(svg,[data-symbol])]:size-5 [&_:is(svg,[data-symbol])]:shrink-0',
        className,
      )}
    >
      <ArrowLeft aria-hidden />
      <span className="min-w-0 truncate">{label}</span>
    </RouteLink>
  );
}
