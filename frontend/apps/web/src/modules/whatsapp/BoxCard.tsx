import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, IconButton } from '@orvya/ui';
import type { WriteMode } from './Thread';

/** Aumenta e diminui a caixa, ao lado do enviar. */
export const ExpandButton = ({ expanded, onExpand }: BoxSize) => (
  <IconButton
    label={expanded ? 'Diminuir a caixa' : 'Aumentar a caixa'}
    size="icon-xs"
    className="no-fill wa-mini-button"
    aria-pressed={expanded}
    onClick={() => onExpand(!expanded)}
  >
    <Icon name={expanded ? 'window-minimize' : 'external-link'} />
  </IconButton>
);

export interface BoxSize {
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
}

const FIELD = '.wa-write:not([hidden]) [contenteditable="true"]';

/**
 * Cartão da resposta e da nota. Ampliado, vira uma janela por cima da página. O conteúdo mora num elemento que só troca de
 * lugar, sem ser montado de novo: o texto, os anexos, a citação e a gravação continuam como estavam.
 */
export function BoxCard({
  mode,
  expanded,
  onExpand,
  children,
}: BoxSize & { mode: WriteMode; children: ReactNode }) {
  const slot = useRef<HTMLDivElement>(null);
  const [host] = useState(() => {
    const el = document.createElement('div');
    el.className = 'wa-chat wa-box-host';
    return el;
  });
  useLayoutEffect(() => {
    slot.current?.append(host);
    return () => host.remove();
  }, [host]);

  const title = mode === 'note' ? 'Adicionar uma nota' : 'Escrever uma resposta';
  useLayoutEffect(() => {
    const place = slot.current;
    if (!expanded || !place) return;
    // Com a janela aberta, a página por trás fica parada; menus e diálogos abrem fora dela e seguem valendo.
    const page = place.closest<HTMLElement>('body > *');
    host.dataset.expanded = '';
    document.body.append(host);
    page?.setAttribute('inert', '');
    return () => {
      delete host.dataset.expanded;
      page?.removeAttribute('inert');
      if (place.isConnected) place.append(host);
    };
  }, [expanded, host]);

  // Trocar de lugar tira o foco do campo, na ida e na volta.
  const before = useRef(expanded);
  useEffect(() => {
    if (before.current === expanded) return;
    before.current = expanded;
    host.querySelector<HTMLElement>(FIELD)?.focus();
  }, [expanded, host]);

  return (
    <div ref={slot}>
      {createPortal(
        <>
          {expanded && <div aria-hidden className="wa-box-veil" onClick={() => onExpand(false)} />}
          <div
            key="card"
            className="wa-box-card"
            data-mode={mode}
            {...(expanded && { role: 'dialog', 'aria-modal': true, 'aria-label': title })}
            onKeyDown={(e) => {
              // O Escape dos menus abertos daqui é deles, e o que a caixa já usou também.
              if (!expanded || e.key !== 'Escape' || e.defaultPrevented) return;
              if (!e.currentTarget.contains(e.target as Node)) return;
              e.stopPropagation();
              onExpand(false);
            }}
          >
            {expanded && (
              <header key="title" className="wa-box-title">
                <h2>{title}</h2>
                <IconButton
                  label="Fechar a janela"
                  className="no-fill wa-tool"
                  onClick={() => onExpand(false)}
                >
                  <Icon name="times" />
                </IconButton>
              </header>
            )}
            {children}
          </div>
        </>,
        host,
      )}
    </div>
  );
}
