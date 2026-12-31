/*! Material Icons (Google) - https://fonts.google.com/icons - License: Apache 2.0 */
import { useId } from 'react';
import { cn } from '@orvya/ui/lib/utils';

/** O alfinete do chat do WhatsApp, cheio. */
export const PIN_PATH =
  'M17 2H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3V4h1c.55 0 1-.45 1-1s-.45-1-1-1z';
/** O vão de dentro do alfinete: com ele, só o contorno. */
const PIN_HOLE = 'M14 4v5c0 1.12.37 2.16 1 3H9c.65-.86 1-1.9 1-3V4h4z';

/**
 * Alfinete do menu lateral, com o desenho do chat do WhatsApp (31/12/2026, pedido do dono): cheio quando o item está
 * fixado; de contorno e riscado quando não está.
 */
export function PinIcon({ pinned, className }: { pinned: boolean; className?: string }) {
  const mask = useId();
  return (
    <span aria-hidden data-pinned={pinned} className={cn('app-icon', className)}>
      <svg viewBox="0 0 24 24" fill="currentColor" focusable="false">
        {pinned ? (
          <path d={PIN_PATH} />
        ) : (
          <>
            {/* A máscara abre um respiro em volta do risco, em qualquer fundo. */}
            <mask id={mask} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
              <path d="M0 0h24v24H0z" fill="white" />
              <path d="M2 4.8 19.2 22M4.8 2 22 19.2" stroke="black" strokeWidth="2" />
            </mask>
            <path mask={`url(#${mask})`} fillRule="evenodd" d={PIN_PATH + PIN_HOLE} />
            <path d="M3.4 3.4 20.6 20.6" stroke="currentColor" strokeWidth="2" />
          </>
        )}
      </svg>
    </span>
  );
}
