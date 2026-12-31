import { useGreeting, type DayPart } from '@/lib/greeting';

/** O céu do momento, em traço fino: o sol nascendo, o sol alto ou a lua. */
function Sky({ part }: { part: DayPart }) {
  return (
    <svg
      viewBox="0 0 120 80"
      width={120}
      height={80}
      aria-hidden
      className="fill-none stroke-primary"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {part === 'morning' && (
        <>
          <path className="fill-primary/10" d="M42 62a18 18 0 0 1 36 0Z" />
          <path d="M60 34v-9M80.5 42l6.5-6.5M39.5 42 33 35.5" />
        </>
      )}
      {part === 'afternoon' && (
        <>
          <circle className="fill-primary/10" cx="60" cy="34" r="13" />
          <path d="M60 14V8M80 34h6M34 34h6M74.1 19.9l4.3-4.3M41.6 15.6l4.3 4.3M74.1 48.1l4.3 4.3M41.6 52.4l4.3-4.3" />
        </>
      )}
      {part === 'night' && (
        <>
          <path className="fill-primary/10" d="M67 16a20 20 0 1 0 13 29 17 17 0 0 1-13-29Z" />
          <path d="M84 18v6M81 21h6M92 34v4M90 36h4" />
        </>
      )}
      {/* O horizonte, com o reflexo embaixo. */}
      <path className="stroke-border" d="M18 62h84M40 70h40" />
    </svg>
  );
}

/**
 * A saudação e o dia no lugar do conteúdo do "Calendário de conteúdo", enquanto nenhuma atividade foi escolhida (31/12/2026, pedido
 * do dono). `main`: no Início ela é o título da página, que sai do topo; no calendário, a página já tem o dela.
 */
export function DayGreeting({ main, hint }: { main?: boolean; hint?: string }) {
  const { part, text, today } = useGreeting();
  const Title = main ? 'h1' : 'h2';
  return (
    <div className="flex min-h-80 min-w-0 flex-col items-center justify-center gap-4 px-4 py-8 text-center">
      <Sky part={part} />
      <div className="min-w-0">
        <Title className="m-0 font-heading text-xl leading-7 font-semibold [overflow-wrap:anywhere] text-foreground">
          {text}
        </Title>
        <p className="m-0 mt-1 text-sm text-muted-foreground">{today}</p>
      </div>
      {hint && <p className="m-0 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}
