import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';

/**
 * Seção das Configurações num cartão (02/01/2027, pedido do dono, no formato da Intercom; antes, um campo por linha): à
 * esquerda, o título, a explicação e a ação; à direita, os campos, com o rótulo em cima. Sem espaço, um embaixo do outro. `id` é
 * o destino da pesquisa de configurações (`#id` no endereço).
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
  /** Sem título quando a página já leva o nome da seção: o conteúdo ocupa o cartão inteiro. */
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
  const intro = title || description || action;
  return (
    <section
      ref={root}
      id={id}
      aria-labelledby={title ? titleId : undefined}
      className={cn(
        '@container/section min-w-0 scroll-mt-32 rounded-lg border border-border bg-background p-4 text-sm md:p-6',
        className,
      )}
    >
      <div
        className={cn(
          intro &&
            'grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-5 @2xl/section:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]',
        )}
      >
        {intro && (
          <div className="min-w-0">
            {title && (
              <h3 id={titleId} className="m-0 text-base leading-6 font-medium text-foreground">
                {title}
              </h3>
            )}
            {description && (
              <p className="m-0 mt-1 text-sm leading-5 text-pretty text-muted-foreground">{description}</p>
            )}
            {action && <div className="mt-3">{action}</div>}
          </div>
        )}
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

/** Lugar das ações no cabeçalho da página (SideNav.tsx). */
export const SettingsActionsSlot = createContext<HTMLElement | null>(null);

/** Ação principal da página, no cabeçalho dela; fora das páginas com menu secundário, no topo do conteúdo, à direita. */
export function SettingsActions({ children }: { children: ReactNode }) {
  const slot = useContext(SettingsActionsSlot);
  return slot ? createPortal(children, slot) : <div className="mb-4 flex justify-end gap-2">{children}</div>;
}

/** Salvar no cabeçalho da página, apagado enquanto nada mudou; com alteração, também o Cancelar. */
export function SettingsSave({
  form,
  dirty,
  loading,
  disabled = false,
  onSave,
  onDiscard,
}: {
  /** `id` do formulário que o botão envia; sem ele, `onSave`. */
  form?: string;
  dirty: boolean;
  loading: boolean;
  disabled?: boolean;
  onSave?: () => void;
  onDiscard: () => void;
}) {
  return (
    <SettingsActions>
      {dirty && (
        <Button size="sm" variant="cancel" disabled={loading} onClick={onDiscard}>
          Cancelar
        </Button>
      )}
      <Button
        size="sm"
        type={form ? 'submit' : 'button'}
        form={form}
        disabled={!dirty || disabled}
        loading={loading}
        onClick={onSave}
      >
        Salvar
      </Button>
    </SettingsActions>
  );
}

/**
 * O que veio do servidor para o formulário da página, trocado só quando não há alteração por salvar: uma atualização em segundo
 * plano não apaga o que a pessoa digita. O formulário informa em `dirty` e se remonta com a `version`.
 */
export function useFormSource<T>(data: T | undefined) {
  const [source, setSource] = useState(data);
  const [round, setRound] = useState(0);
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current) setSource(data);
  }, [data]);
  return {
    source,
    dirty,
    version: `${round}:${JSON.stringify(source)}`,
    /** Volta ao que está salvo. */
    reset: () => {
      dirty.current = false;
      setSource(data);
      setRound((n) => n + 1);
    },
  };
}
