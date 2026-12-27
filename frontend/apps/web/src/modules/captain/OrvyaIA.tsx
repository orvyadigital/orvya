import { useEffect, useRef, useState } from 'react';
import { ORVYA_IA } from '@orvya/ui';

export type OrvyaIAForma = keyof typeof ORVYA_IA;
export type OrvyaIAEstado = 'parado' | 'ouvindo' | 'pensando' | 'respondeu' | 'abertura';

/** Duração de "pensando" e o momento do ciclo em que a travessa está fechada, em ms (styles/orvya-ia.css). */
const CICLO = 1800;
const FECHADA = 900;

/**
 * Logo do Orvya IA, parado ou em movimento. A forma segue a largura: `horizontal` a partir de 96 px, `sigla` de 32 a 95 e
 * `letra` de 16 a 31. As cores acompanham o tema (letras em Tinta no claro e brancas no escuro); `tom` as fixa.
 *
 * Movimento: `ouvindo` com o microfone gravando, `pensando` do envio até a resposta começar, `respondeu` uma vez quando ela
 * começa e `abertura` na tela de entrada. De `pensando` para `respondeu`, espera a travessa fechar para abrir a faísca. Para
 * quem prefere menos movimento, fica parado.
 */
export function OrvyaIA({
  forma = 'letra',
  estado = 'parado',
  tom,
  tamanho,
  rotulo = 'Orvya IA',
  className,
}: {
  forma?: OrvyaIAForma;
  estado?: OrvyaIAEstado;
  tom?: 'cor' | 'negativo' | 'tinta' | 'branco';
  /** Largura em px. */
  tamanho: number;
  /** Texto para leitores de tela; vazio quando o nome já está escrito ao lado. */
  rotulo?: string;
  className?: string;
}) {
  const faisca = useRef<SVGPathElement>(null);
  const [visivel, setVisivel] = useState(estado);

  useEffect(() => {
    if (estado === visivel) return;
    const animacao = faisca.current?.getAnimations?.()[0];
    let espera = 0;
    if (visivel === 'pensando' && estado === 'respondeu' && animacao) {
      const agora = Number(animacao.currentTime ?? 0) % CICLO;
      espera = (FECHADA - agora + CICLO) % CICLO;
    }
    const relogio = window.setTimeout(() => setVisivel(estado), espera);
    return () => window.clearTimeout(relogio);
  }, [estado, visivel]);

  const { largura, altura, travessa, desenhoFaisca, letras } = ORVYA_IA[forma];
  return (
    <span
      className={className ? `oia ${className}` : 'oia'}
      data-estado={visivel === 'parado' ? undefined : visivel}
      data-tom={tom}
      style={{ width: tamanho }}
      {...(rotulo ? { role: 'img', 'aria-label': rotulo } : { 'aria-hidden': true })}
    >
      <svg viewBox={`0 0 ${largura} ${altura}`} aria-hidden="true" focusable="false">
        <rect className="oia-travessa" {...travessa} />
        <path ref={faisca} className="oia-faisca" d={desenhoFaisca} />
        <path className="oia-letras" d={letras} />
      </svg>
    </span>
  );
}
