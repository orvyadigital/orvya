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
 * Volta para a tela de cima (listagem ou área), acima do título da página (31/12/2026, pedido do dono; antes, o caminho de
 * navegação no aplicativo e um link em texto no painel): só a seta, no desenho do `CircleIconButton`. O `label` é o nome
 * dessa tela, dito na dica e aos leitores de tela.
 */
export function BackLink({ to, label, className }: { to: string; label: string; className?: string }) {
  const name = `Voltar para ${label}`;
  return (
    <RouteLink
      to={to}
      data-slot="back-link"
      aria-label={name}
      title={name}
      className={cn(
        'mb-4 inline-grid size-(--control-h-md) shrink-0 place-items-center rounded-full border border-border bg-background text-secondary-foreground no-underline transition-colors outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/30 [&_:is(svg,[data-symbol])]:size-5',
        className,
      )}
    >
      <ArrowLeft aria-hidden />
    </RouteLink>
  );
}
