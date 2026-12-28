import { ORVYA_IA, arcosDoOrvyaIA, type OrvyaIAForma } from '@orvya/ui';

export type OrvyaIAEstado = 'parado' | 'ouvindo' | 'pensando' | 'respondeu' | 'abertura';

/**
 * Logo do Orvya IA, parado ou em movimento. A forma segue a largura: `horizontal` a partir de 144 px, `vertical` a partir de
 * 96 e `simbolo` a partir de 16, com o traço reforçado abaixo de 24. As cores acompanham o tema (Tinta no claro e branco no
 * escuro, com um arco azul); `tom` as fixa.
 *
 * Movimento: `ouvindo` com o microfone gravando, `pensando` do envio até a resposta começar, `respondeu` uma vez quando ela
 * começa e `abertura` na tela de entrada. Para quem prefere menos movimento, fica parado.
 */
export function OrvyaIA({
  forma = 'simbolo',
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
  const { largura, altura, simbolo, nome } = ORVYA_IA[forma];
  return (
    <span
      className={className ? `oia ${className}` : 'oia'}
      data-estado={estado === 'parado' ? undefined : estado}
      data-tom={tom}
      style={{ width: tamanho }}
      {...(rotulo ? { role: 'img', 'aria-label': rotulo } : { 'aria-hidden': true })}
    >
      <svg viewBox={`0 0 ${largura} ${altura}`} aria-hidden="true" focusable="false">
        <g transform={`translate(${simbolo.x} ${simbolo.y}) scale(${simbolo.escala})`}>
          {arcosDoOrvyaIA(forma, tamanho).map((d, i) => (
            <path key={d} className={`oia-arco oia-a${i + 1}`} d={d} />
          ))}
        </g>
        {nome && (
          <g transform={`translate(${nome.x} ${nome.y})`}>
            <path className="oia-nome" d={nome.d} />
          </g>
        )}
      </svg>
    </span>
  );
}
