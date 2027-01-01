import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@orvya/ui/shadcn/card';

/**
 * Seção das Configurações e do Meu perfil num cartão, como as do Console admin (01/01/2027, pedido do dono; antes, solta
 * na página): título, explicação, ação e, no corpo, um campo por linha, com o rótulo à esquerda (`data-fields="rows"`, em
 * styles/shell.css). `id` é o destino da pesquisa de configurações (`#id` no endereço).
 */
export function SettingsSection({
  id,
  title,
  description,
  action,
  className,
  children,
}: {
  id?: string;
  /** Sem título quando a página já leva o nome da seção. */
  title?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const titleId = useId();
  const root = useRef<HTMLElement>(null);
  // Vindo da pesquisa, a seção só existe depois que a página carrega: ela mesma se mostra.
  useEffect(() => {
    if (id && window.location.hash === `#${id}`) root.current?.scrollIntoView?.();
  }, [id]);
  return (
    <section
      ref={root}
      id={id}
      aria-labelledby={title ? titleId : undefined}
      className="min-w-0 scroll-mt-20"
    >
      <Card data-fields="rows" className={className}>
        {(title || description || action) && (
          <CardHeader className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              {title && (
                <CardTitle id={titleId} role="heading" aria-level={3}>
                  {title}
                </CardTitle>
              )}
              {description && <CardDescription>{description}</CardDescription>}
            </div>
            {action}
          </CardHeader>
        )}
        <CardContent>{children}</CardContent>
      </Card>
    </section>
  );
}

/** Lugar das ações na linha do título da página (AdminLayout). */
export const SettingsActionsSlot = createContext<HTMLElement | null>(null);

/** Ação principal da página das Configurações, na linha do título; fora delas, no topo do conteúdo, à direita. */
export function SettingsActions({ children }: { children: ReactNode }) {
  const slot = useContext(SettingsActionsSlot);
  return slot ? createPortal(children, slot) : <div className="mb-4 flex justify-end">{children}</div>;
}
