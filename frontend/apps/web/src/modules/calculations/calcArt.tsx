import type { ReactNode } from 'react';

/**
 * Ilustrações dos cards da página inicial de Cálculos (30/12/2026, pedido do dono), no estilo dos modelos do HubSpot: uma
 * janela sobre o azul claro, com um esboço do que cada calculadora faz. Só cores do tema, para valer nos dois temas;
 * decorativas, porque o card já traz o título, a descrição e a ação.
 */
function WindowArt({ body = 'fill-card', children }: { body?: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 420 288" aria-hidden focusable="false" className="block h-auto w-full">
      <rect width="420" height="288" className="fill-primary/15" />
      <rect x="36" y="44" width="348" height="260" rx="8" className="fill-foreground/5" />
      <rect x="40" y="40" width="340" height="264" rx="6" className={body} />
      <path d="M40 58V46a6 6 0 0 1 6-6h328a6 6 0 0 1 6 6v12z" className="fill-muted" />
      <circle cx="50" cy="49" r="4" className="fill-destructive" />
      <circle cx="62.5" cy="49" r="4" className="fill-priority-gold" />
      <circle cx="75" cy="49" r="4" className="fill-success" />
      <rect x="182" y="76" width="56" height="8" rx="4" className="fill-muted-foreground/50" />
      {children}
    </svg>
  );
}

/** Linha de texto do esboço. */
const Line = ({ x, y, width }: { x: number; y: number; width: number }) => (
  <rect x={x} y={y} width={width} height="6" rx="3" className="fill-border" />
);

/** Folha branca no centro da janela cinza, saindo por baixo. */
const Sheet = () => <rect x="106" y="98" width="208" height="206" rx="8" className="fill-card" />;

/** Marca de concluído: o círculo verde com o check. */
const Done = ({ x, y }: { x: number; y: number }) => (
  <>
    <circle cx={x} cy={y} r="6" className="fill-success" />
    <path
      d={`M${x - 2.7} ${y}l1.9 1.9 3.6-3.9`}
      fill="none"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="stroke-card"
    />
  </>
);

const stroke = {
  fill: 'none',
  strokeWidth: 3,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  className: 'stroke-primary/50',
} as const;

/** Atualização judicial: o valor que cresce mês a mês e as linhas da memória de cálculo. */
export const DebtArt = () => (
  <WindowArt>
    {[28, 40, 54, 70, 88].map((height, i) => (
      <rect
        key={height}
        x={112 + i * 42}
        y={204 - height}
        width="28"
        height={height}
        rx="3"
        className={i === 4 ? 'fill-primary/50' : 'fill-primary/20'}
      />
    ))}
    <path d="M126 162l42-13 42-15 42-17 34-20" {...stroke} />
    <path d="M274 95l13 1-5 12" {...stroke} />
    <rect x="100" y="204" width="220" height="2" className="fill-border" />
    {[222, 240, 258].map((y, i) => (
      <g key={y}>
        <Line x={112} y={y} width={[112, 92, 124][i]!} />
        <Line x={270} y={y} width={38} />
      </g>
    ))}
  </WindowArt>
);

/** Utilidades: um bloco para cada ferramenta (tempo, simulador, PDF e busca de padrões). */
export const ToolsArt = () => (
  <WindowArt body="fill-muted">
    {[
      { x: 108, y: 100 },
      { x: 214, y: 100 },
      { x: 108, y: 194 },
      { x: 214, y: 194 },
    ].map(({ x, y }) => (
      <g key={`${x}-${y}`}>
        <rect x={x} y={y} width="98" height="86" rx="8" className="fill-card" />
        <Line x={x + 20} y={y + 64} width={58} />
      </g>
    ))}
    {/* Relógio */}
    <circle cx="157" cy="134" r="16" {...stroke} />
    <path d="M157 125v9l6 4" {...stroke} />
    {/* Calculadora */}
    <rect x="249" y="117" width="28" height="34" rx="4" {...stroke} />
    <path
      d="M256 126h14M256 136h.01M263 136h.01M270 136h.01M256 143h.01M263 143h.01M270 143h.01"
      {...stroke}
    />
    {/* Páginas do PDF */}
    <path d="M150 215v-3a3 3 0 0 1 3-3h12l8 8v18a3 3 0 0 1-3 3h-3" {...stroke} />
    <rect x="141" y="217" width="24" height="28" rx="3" {...stroke} />
    {/* Lupa */}
    <circle cx="260" cy="225" r="12" {...stroke} />
    <path d="M269 234l8 8" {...stroke} />
  </WindowArt>
);

/** RGPS Benefícios: o segurado, a barra do tempo de contribuição e os requisitos cumpridos. */
export const BenefitsArt = () => (
  <WindowArt body="fill-muted">
    <Sheet />
    <circle cx="210" cy="124" r="10" {...stroke} />
    <path d="M191 154v-2a13 13 0 0 1 13-13h12a13 13 0 0 1 13 13v2" {...stroke} />
    <Line x={126} y={170} width={54} />
    <Line x={262} y={170} width={32} />
    <rect x="126" y="184" width="168" height="10" rx="5" className="fill-muted" />
    <rect x="126" y="184" width="118" height="10" rx="5" className="fill-primary/50" />
    <circle cx="244" cy="189" r="8" className="fill-card stroke-primary/50" strokeWidth="3" />
    {[218, 240, 262].map((y, i) => (
      <g key={y}>
        <Done x={132} y={y} />
        <Line x={148} y={y - 3} width={[122, 96, 134][i]!} />
      </g>
    ))}
  </WindowArt>
);

/** RGPS Atrasados: as parcelas vencidas, uma a uma, e o total. */
export const ArrearsArt = () => (
  <WindowArt body="fill-muted">
    <Sheet />
    <circle cx="210" cy="134" r="21" {...stroke} />
    <text x="210" y="140" textAnchor="middle" fontSize="17" fontWeight="600" className="fill-primary/60">
      R$
    </text>
    {[172, 188, 204].map((y, i) => (
      <g key={y}>
        <circle cx="130" cy={y + 3} r="3.5" className="fill-muted-foreground/50" />
        <Line x={142} y={y} width={[74, 62, 80][i]!} />
        <Line x={258} y={y} width={36} />
      </g>
    ))}
    <rect x="126" y="226" width="168" height="26" rx="4" className="fill-primary/50" />
    <rect x="138" y="236" width="40" height="6" rx="3" className="fill-card" />
    <rect x="244" y="236" width="38" height="6" rx="3" className="fill-card" />
  </WindowArt>
);

/** Meus cálculos: a lista dos cálculos salvos, cada um com a sua situação. */
export const SavedArt = () => (
  <WindowArt>
    {['fill-success/40', 'fill-priority-gold/50', 'fill-success/40'].map((tone, i) => {
      const y = 100 + i * 56;
      return (
        <g key={y}>
          <rect
            x="82"
            y={y}
            width="256"
            height="46"
            rx="8"
            className="fill-card stroke-border"
            strokeWidth="1.5"
          />
          <path d={`M99 ${y + 12}h9l6 6v16h-15z`} {...stroke} strokeWidth={2.4} />
          <Line x={128} y={y + 13} width={[104, 84, 116][i]!} />
          <Line x={128} y={y + 27} width={[62, 74, 54][i]!} />
          <rect x="284" y={y + 16} width="40" height="14" rx="7" className={tone} />
        </g>
      );
    })}
  </WindowArt>
);
