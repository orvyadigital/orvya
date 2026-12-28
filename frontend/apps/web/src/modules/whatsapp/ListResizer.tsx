import { useRef, useState } from 'react';

/**
 * Largura da lista de conversas no computador, ajustada arrastando a alça na borda dela (28/12/2026, pedido do dono).
 * Fica no navegador; sem escolha, vale a do CSS da página. Na tela apertada, a lista cede antes da conversa: quem garante
 * o espaço da conversa é o CSS (`.wa-list` e `.wa-thread`), não o número guardado aqui.
 */
export const LIST_MIN = 260;
export const LIST_MAX = 480;
const LIST_DEFAULT = 300;
const STEP = 16;
const KEY = 'orvya.whatsapp.list.width';

const clamp = (width: number) => Math.min(LIST_MAX, Math.max(LIST_MIN, Math.round(width)));

export function readListWidth(): number | null {
  try {
    const saved = Number(localStorage.getItem(KEY));
    return saved ? clamp(saved) : null;
  } catch {
    return null;
  }
}

function saveListWidth(width: number | null) {
  try {
    if (width === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(width));
  } catch {
    /* navegação privada */
  }
}

/** Alça com o desenho da do menu do Orvya IA (`captain-assistant.css`). Setas mudam 16 px; duplo clique volta ao padrão. */
export function ListResizer({
  width,
  onWidth,
}: {
  /** `null`: a largura padrão. */
  width: number | null;
  onWidth: (width: number | null) => void;
}) {
  const grip = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; width: number; now: number } | null>(null);
  const [resizing, setResizing] = useState(false);
  // A largura na tela, que pode ser menor que a escolhida: é dela que o arrasto parte.
  const current = () =>
    clamp(
      grip.current?.parentElement?.previousElementSibling?.getBoundingClientRect().width ||
        (width ?? LIST_DEFAULT),
    );
  const finish = () => {
    const drag = start.current;
    if (!drag) return;
    start.current = null;
    setResizing(false);
    if (drag.now !== drag.width) saveListWidth(drag.now);
  };
  return (
    <div className="captain-breeze-nav-resizer max-lg:hidden">
      <div
        ref={grip}
        role="separator"
        aria-orientation="vertical"
        aria-label="Largura da lista de conversas"
        aria-valuemin={LIST_MIN}
        aria-valuemax={LIST_MAX}
        aria-valuenow={width ?? LIST_DEFAULT}
        aria-valuetext={width === null ? 'Padrão' : `${width} pixels`}
        tabIndex={0}
        data-resizing={resizing ? '' : undefined}
        className="captain-breeze-nav-grip"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          const from = current();
          start.current = { x: e.clientX, width: from, now: from };
          setResizing(true);
        }}
        onPointerMove={(e) => {
          const drag = start.current;
          if (!drag) return;
          const next = clamp(drag.width + e.clientX - drag.x);
          if (next === drag.now) return;
          drag.now = next;
          onWidth(next);
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onDoubleClick={() => {
          onWidth(null);
          saveListWidth(null);
        }}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowLeft' ? -STEP : e.key === 'ArrowRight' ? STEP : 0;
          if (!step) return;
          e.preventDefault();
          const next = clamp(current() + step);
          onWidth(next);
          saveListWidth(next);
        }}
      />
    </div>
  );
}
