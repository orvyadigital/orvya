import type { MouseEvent, ReactNode } from 'react';

/** Ponta do balão, no canto de cima da primeira mensagem de cada sequência. */
function Tail({ mine }: { mine: boolean }) {
  return (
    <svg aria-hidden viewBox="0 0 8 13" width="8" height="13" className="wa-tail">
      {mine ? (
        <path d="M0 0h5.4c1.7 0 2.3 1.2 1.3 2.6L0 12z" fill="currentColor" />
      ) : (
        <>
          <path d="M8 0H2.6C.9 0 .3 1.2 1.3 2.6L8 12z" fill="currentColor" />
          <path d="M8 .5H2.6C1.3.5.9 1.4 1.7 2.4L7.5 11" fill="none" className="wa-tail-line" />
        </>
      )}
    </svg>
  );
}

/**
 * Balão no layout do WhatsApp Web: o do cliente à esquerda, o do escritório à direita, com a ponta só na primeira mensagem
 * de cada sequência. As cores são as do app; as medidas ficam em `styles/whatsapp.css`.
 */
export function Bubble({
  mine,
  first,
  media,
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

/** Mensagem citada, no balão e na caixa: a faixa ao lado, quem escreveu e o começo do texto. */
export function Quote({ author, text }: { author: string; text: string }) {
  return (
    <>
      <span className="wa-quote-author">{author}</span>
      <span className="wa-quote-text">{text}</span>
    </>
  );
}
