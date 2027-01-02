import type { MouseEvent, ReactNode } from 'react';

/** Ponta do balão, no canto de cima da primeira mensagem de cada sequência. */
function Tail({ mine }: { mine: boolean }) {
  const d = mine ? 'M0 0h5.3c1.7 0 2.3 1.2 1.3 2.6L0 11.2z' : 'M8 0H2.7C1 0 .4 1.2 1.4 2.6L8 11.2z';
  return (
    <svg aria-hidden viewBox="0 0 8 13" width="8" height="13" className="wa-tail">
      <path d={d} transform="translate(0 1)" className="wa-tail-shadow" />
      <path d={d} fill="currentColor" />
    </svg>
  );
}

/**
 * Balão no layout do WhatsApp Business Web (02/01/2027, pedido do dono): o do cliente à esquerda, em cinza, e o do
 * escritório à direita, no azul do app, com a ponta só na primeira mensagem de cada sequência e a hora na última linha. As
 * cores e as medidas ficam em `styles/whatsapp.css`.
 */
export function Bubble({
  mine,
  first,
  media,
  photo,
  sound,
  bare,
  over,
  line,
  menu,
  sending,
  onContextMenu,
  children,
}: {
  mine: boolean;
  first: boolean;
  /** Foto, vídeo ou documento: o arquivo quase encosta na borda do balão. */
  media?: boolean;
  /** Foto: o balão tem a largura dela. */
  photo?: boolean;
  /** Áudio: a largura e as margens do tocador. */
  sound?: boolean;
  /** Figurinha: sem balão em volta. */
  bare?: boolean;
  /** A hora fica por cima da foto. */
  over?: boolean;
  /** A hora fica numa linha só dela. */
  line?: boolean;
  /** Tem a seta de opções. */
  menu?: boolean;
  sending?: boolean;
  onContextMenu?: (event: MouseEvent<HTMLElement>) => void;
  children: ReactNode;
}) {
  return (
    <div
      className="wa-bubble"
      onContextMenu={onContextMenu}
      data-side={mine ? 'out' : 'in'}
      data-first={first || undefined}
      data-media={media || undefined}
      data-photo={photo || undefined}
      data-sound={sound || undefined}
      data-bare={bare || undefined}
      data-over={over || undefined}
      data-line={line || undefined}
      data-menu={menu || undefined}
      data-sending={sending || undefined}
    >
      {first && !bare && <Tail mine={mine} />}
      {children}
    </div>
  );
}
