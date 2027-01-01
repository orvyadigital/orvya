import type { MouseEvent, ReactNode } from 'react';

/**
 * Balão da conversa: o do cliente à esquerda, em cinza, e o do escritório à direita, em azul claro. As cores e as medidas
 * ficam em `styles/whatsapp.css`.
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
      {children}
    </div>
  );
}
