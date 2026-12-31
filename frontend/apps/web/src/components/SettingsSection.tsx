import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@orvya/ui/lib/utils';

/**
 * Seção das Configurações e do Meu perfil (31/12/2026): título, explicação e campos soltos na página, com uma linha entre
 * uma seção e outra, sem cartão em volta. `id` é o destino da pesquisa de configurações (`#id` no endereço).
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
      className={cn('min-w-0 scroll-mt-20 border-b border-border pb-8 last:border-b-0 last:pb-0', className)}
    >
      {(title || description || action) && (
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            {title && (
              <h3 id={titleId} className="m-0 text-base text-foreground">
                {title}
              </h3>
            )}
            {description && <p className="m-0 mt-0.5 text-sm text-muted-foreground">{description}</p>}
          </div>
          {action}
        </div>
      )}
      {children}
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
