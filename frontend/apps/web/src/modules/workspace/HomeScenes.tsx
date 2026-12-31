import type { ReactNode } from 'react';
import type { DayPart } from '@/lib/greeting';

/*
 * Cenas da página Início (31/12/2026, pedido do dono): a mesa em traço fino, com a xícara, o vaso e um objeto no centro para
 * cada momento. As cores vêm dos tokens, com o tema escuro. A página mostra uma por vez, sempre como enfeite do texto.
 */

/** Quadro das cenas. As dos avisos têm 320×212, com a mesa em y=182; a da abertura é maior. */
function Scene({
  width = 320,
  height = 212,
  className = 'max-w-80',
  children,
}: {
  width?: number;
  height?: number;
  className?: string;
  children: ReactNode;
}) {
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      className={`h-auto w-full fill-none stroke-primary ${className}`}
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/** O fundo claro que reúne a cena e a mesa com o reflexo. */
const Table = () => (
  <>
    <circle className="fill-primary/5 stroke-none" cx="160" cy="104" r="96" />
    <path className="stroke-border" d="M20 182h280M96 196h128" />
  </>
);

/** Folha de calendário, com a faixa, as argolas e o canto de baixo virado (`fold`). `x` e `y` são o canto de cima. */
function Sheet({
  x,
  y,
  w,
  h,
  head,
  fold,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  head: number;
  fold: number;
}) {
  const r = 16;
  const curl = Math.round(fold * 0.4);
  const top = `V${y + r}a${r} ${r} 0 0 1 ${r}-${r}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}`;
  return (
    <>
      <path
        className="fill-background"
        d={`M${x} ${y + h - r}${top}V${y + h - fold}l-${fold} ${fold}H${x + r}a${r} ${r} 0 0 1-${r}-${r}Z`}
      />
      <path
        className="fill-primary/15"
        d={`M${x + w} ${y + h - fold}h-${fold - curl}a${curl} ${curl} 0 0 0-${curl} ${curl}v${fold - curl}Z`}
      />
      <path className="fill-primary" d={`M${x} ${y + head}${top}V${y + head}Z`} />
      {[0.21, 0.79].map((at) => (
        <rect
          key={at}
          className="fill-background"
          x={x + w * at - 5}
          y={y - 12}
          width="10"
          height="24"
          rx="5"
        />
      ))}
    </>
  );
}

/** Xícara no pires; `x` é o meio e `y`, a mesa. */
const Cup = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x} ${y})`}>
    <path className="fill-background" d="M-23-42h46v20a16 16 0 0 1-16 16h-14a16 16 0 0 1-16-16Z" />
    <path d="M23-36h5a9 9 0 0 1 0 18h-6M-29 0h58" />
    <path className="stroke-border" d="M-8-54c-5-6 5-9 0-15M8-54c-5-6 5-9 0-15" />
  </g>
);

/** Vaso com a planta; `x` é o meio e `y`, a mesa. */
const Plant = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x} ${y})`}>
    <path className="fill-primary/15" d="M0-32c-16-2-22-12-21-25 14 1 21 10 21 25Z" />
    <path className="fill-primary/15" d="M0-40c-3-17 4-28 18-33 5 15-2 28-18 33Z" />
    <path d="M0-28v-12" />
    <path className="fill-background" d="M-18-28h36l-4 24a5 5 0 0 1-5 4h-18a5 5 0 0 1-5-4Z" />
  </g>
);

/** Nuvem de 88 px de largura; `x` e `y` são o canto de baixo, à esquerda. */
const Cloud = ({ x, y }: { x: number; y: number }) => (
  <path
    className="fill-background stroke-border"
    d={`M${x + 13} ${y}h62a13 13 0 0 0 1-26 20 20 0 0 0-38-7 16 16 0 0 0-25 7 13 13 0 0 0 0 26Z`}
  />
);

/** Brilhos em cruz, nas posições dadas. */
const Sparks = ({ at, soft }: { at: [number, number][]; soft?: boolean }) => (
  <path
    className={soft ? 'stroke-border' : undefined}
    d={at.map(([x, y]) => `M${x} ${y - 5}v10M${x - 5} ${y}h10`).join('')}
  />
);

/** Abertura do dia: a folha com o dia da semana e o número de hoje, e o céu do momento atrás (sol nascendo, sol alto ou lua). */
export function DayScene({ part, weekday, day }: { part: DayPart; weekday: string; day: number }) {
  return (
    <Scene width={440} height={264} className="max-w-115">
      <circle className="fill-primary/5 stroke-none" cx="220" cy="130" r="122" />
      {part === 'morning' && (
        <>
          <circle className="fill-primary/15" cx="306" cy="126" r="36" />
          <path d="M306 78V66M340 92l8.5-8.5M354 126h12" />
        </>
      )}
      {part === 'afternoon' && (
        <>
          <circle className="fill-primary/15" cx="312" cy="70" r="36" />
          <path d="M312 22V10M346 36l8.5-8.5M360 70h12M278 36l-8.5-8.5" />
        </>
      )}
      {part === 'night' ? (
        <>
          <path className="fill-primary/15" d="M316 30a40 40 0 1 0 38 56 33 33 0 0 1-38-56Z" />
          <Sparks at={[[362, 36], [386, 78]]} />
          <Sparks at={[[84, 65], [118, 99], [56, 115]]} soft />
        </>
      ) : (
        <Cloud x={43} y={106} />
      )}
      {part === 'afternoon' && (
        <path
          className="fill-background stroke-border"
          d="M336 112h44a10 10 0 0 0 1-20 15 15 0 0 0-28-5 12 12 0 0 0-17 5 10 10 0 0 0 0 20Z"
        />
      )}
      <path className="stroke-border" d="M28 228h384M128 244h184" />
      <Sheet x={144} y={66} w={152} h={162} head={40} fold={30} />
      <text
        x="220"
        y="96"
        textAnchor="middle"
        fontSize={15}
        letterSpacing={1.5}
        className="fill-primary-foreground stroke-none font-heading font-semibold"
      >
        {weekday}
      </text>
      <text
        x="220"
        y="188"
        textAnchor="middle"
        fontSize={72}
        className="fill-foreground stroke-none font-heading font-semibold"
      >
        {day}
      </text>
      <Cup x={85} y={228} />
      <Plant x={354} y={228} />
    </Scene>
  );
}

/** Tudo concluído: a folha com o check, entre confetes. */
export const DoneScene = () => (
  <Scene>
    <Table />
    <Sheet x={102} y={54} w={116} h={128} head={30} fold={26} />
    <circle className="fill-success stroke-none" cx="158" cy="130" r="28" />
    <path className="stroke-background" strokeWidth={5} d="m145.5 131 8.5 8.5 17-17" />
    {/* O lança-confetes. */}
    <path className="fill-primary/15" d="M36 182l17-47 30 30Z" />
    <path className="fill-background" d="M53 135c5-5 16 1 23 8s12 17 7 22-16-1-23-8-12-17-7-22Z" />
    <Plant x={264} y={182} />
    <path d="M78 128c2-9 11-7 10-16s-10-8-7-18" />
    <path className="stroke-warning" d="M60 118c-8-5-3-12-10-17s-10 0-15-6" />
    <path className="stroke-success" d="M232 66c8-2 7-10 15-11s8 6 16 3" />
    <g className="stroke-none">
      <path className="fill-success" d="m64 78 8 3-3 8-8-3ZM290 92l8 1-1 8-8-1Z" />
      <path className="fill-warning" d="m84 58 7-4 4 7-7 4ZM236 96l8 2-2 8-8-2Z" />
      <path className="fill-primary" d="m38 66 8-1 1 8-8 1ZM260 84l6-5 5 6-6 5ZM218 28l8 3-3 8-8-3Z" />
      <circle className="fill-primary" cx="66" cy="44" r="3.5" />
      <circle className="fill-success" cx="108" cy="30" r="3.5" />
      <circle className="fill-warning" cx="160" cy="24" r="3.5" />
      <circle className="fill-warning" cx="284" cy="62" r="3.5" />
      <circle className="fill-success" cx="26" cy="118" r="3" />
      <circle className="fill-primary" cx="248" cy="38" r="3" />
    </g>
  </Scene>
);

/** Dia livre: a folha só com o sol, e o café na mesa. */
export const FreeScene = () => (
  <Scene>
    <Table />
    <Cloud x={230} y={80} />
    <Sparks at={[[70, 62], [48, 96]]} soft />
    <Sheet x={102} y={54} w={116} h={128} head={30} fold={26} />
    <circle className="fill-primary/15" cx="158" cy="131" r="15" />
    <path d="M158 107v-5M158 160v-5M182 131h5M129 131h5M175 114l3.5-3.5M137.5 151.5l3.5-3.5M175 148l3.5 3.5M137.5 110.5l3.5 3.5" />
    <Plant x={56} y={182} />
    <Cup x={258} y={182} />
  </Scene>
);

/** Lista de tarefas vazia: a prancheta com as linhas em branco. */
export const ListScene = () => (
  <Scene>
    <Table />
    <Sparks at={[[248, 58], [272, 88]]} />
    <Sparks at={[[70, 66]]} soft />
    <rect className="fill-background" x="104" y="42" width="112" height="140" rx="16" />
    <rect className="fill-primary" x="136" y="32" width="48" height="20" rx="8" />
    {[72, 104, 136].map((y) => (
      <g key={y}>
        <rect className="fill-primary/15" x="122" y={y} width="18" height="18" rx="5" />
        <path className="stroke-border" d={`M152 ${y + 9}h${y === 104 ? 30 : 44}`} />
      </g>
    ))}
    <Cup x={56} y={182} />
    <Plant x={264} y={182} />
  </Scene>
);

/** Lixeira vazia. */
export const TrashScene = () => (
  <Scene>
    <Table />
    <Sparks at={[[84, 84], [238, 60]]} />
    <Sparks at={[[62, 112], [262, 84]]} soft />
    <path className="fill-background" d="M116 78h88l-8 94a11 11 0 0 1-11 10h-50a11 11 0 0 1-11-10Z" />
    <path className="stroke-border" d="M142 100l3 60M160 100v60M178 100l-3 60" />
    <path d="M144 62v-7a9 9 0 0 1 9-9h14a9 9 0 0 1 9 9v7" />
    <rect className="fill-primary" x="104" y="62" width="112" height="16" rx="8" />
    <Plant x={264} y={182} />
  </Scene>
);
