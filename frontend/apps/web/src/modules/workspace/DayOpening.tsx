import { Button, PageTitle } from '@orvya/ui';
import { todayIso } from '@/lib/format';
import { useGreeting, type DayPart } from '@/lib/greeting';

/**
 * A folha do dia na mesa, em traço fino, com o céu do momento atrás: o sol nascendo, o sol alto ou a lua. A folha traz o
 * dia da semana e o número de hoje.
 */
function DayScene({ part, weekday, day }: { part: DayPart; weekday: string; day: number }) {
  return (
    <svg
      viewBox="0 0 440 264"
      aria-hidden
      className="h-auto w-full max-w-115 fill-none stroke-primary"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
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
          <path d="M362 30v12M356 36h12M386 74v8M382 78h8" />
          <path className="stroke-border" d="M84 60v10M79 65h10M118 96v6M115 99h6M56 112v6M53 115h6" />
        </>
      ) : (
        <>
          <path
            className="fill-background stroke-border"
            d="M56 106h62a13 13 0 0 0 1-26 20 20 0 0 0-38-7 16 16 0 0 0-25 7 13 13 0 0 0 0 26Z"
          />
          {part === 'afternoon' && (
            <path
              className="fill-background stroke-border"
              d="M336 112h44a10 10 0 0 0 1-20 15 15 0 0 0-28-5 12 12 0 0 0-17 5 10 10 0 0 0 0 20Z"
            />
          )}
        </>
      )}
      {/* A mesa. */}
      <path className="stroke-border" d="M28 228h384M128 244h184" />
      {/* A folha, com o canto de baixo virado, cobre parte do céu. */}
      <path
        className="fill-background"
        d="M162 66h116a18 18 0 0 1 18 18v114l-30 30H162a18 18 0 0 1-18-18V84a18 18 0 0 1 18-18Z"
      />
      <path className="fill-primary/15" d="M296 198h-18a12 12 0 0 0-12 12v18Z" />
      <path className="fill-primary" d="M144 106V84a18 18 0 0 1 18-18h116a18 18 0 0 1 18 18v22Z" />
      <rect className="fill-background" x="175" y="54" width="10" height="24" rx="5" />
      <rect className="fill-background" x="255" y="54" width="10" height="24" rx="5" />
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
      {/* A xícara no pires. */}
      <path className="fill-background" d="M62 186h46v20a16 16 0 0 1-16 16H78a16 16 0 0 1-16-16Z" />
      <path d="M108 192h5a9 9 0 0 1 0 18h-6M56 228h58" />
      <path className="stroke-border" d="M77 174c-5-6 5-9 0-15M93 174c-5-6 5-9 0-15" />
      {/* O vaso. */}
      <path className="fill-primary/15" d="M354 196c-16-2-22-12-21-25 14 1 21 10 21 25Z" />
      <path className="fill-primary/15" d="M354 188c-3-17 4-28 18-33 5 15-2 28-18 33Z" />
      <path d="M354 200v-12" />
      <path className="fill-background" d="M336 200h36l-4 24a5 5 0 0 1-5 4h-18a5 5 0 0 1-5-4Z" />
    </svg>
  );
}

/**
 * Abertura do Início (31/12/2026, pedido do dono): a saudação, o dia e o convite no lugar da lista, até a pessoa pedir as
 * atividades. A saudação é o `h1` da página enquanto ela está aqui; o cabeçalho a recebe de volta com a lista.
 */
export function DayOpening({ onOpen }: { onOpen: () => void }) {
  const { part, text, today } = useGreeting();
  return (
    <div className="flex min-w-0 flex-col items-center px-4 pt-4 pb-10 text-center">
      <DayScene part={part} weekday={today.slice(0, 3).toUpperCase()} day={Number(todayIso().slice(8))} />
      <PageTitle className="mt-6 text-xl leading-7 font-semibold">{text}</PageTitle>
      <p className="m-0 mt-1 text-sm text-muted-foreground">{today}</p>
      <h2 className="m-0 mt-6 font-heading text-3xl leading-tight font-semibold tracking-tight text-balance text-foreground @lg/block:text-4xl">
        O que temos para hoje?
      </h2>
      <Button className="mt-6" onClick={onOpen}>
        Ver atividades de hoje
      </Button>
    </div>
  );
}
