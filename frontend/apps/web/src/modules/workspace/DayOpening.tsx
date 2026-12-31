import { Button, PageTitle } from '@orvya/ui';
import { todayIso } from '@/lib/format';
import { useGreeting, type DayPart } from '@/lib/greeting';

/** A folha do dia na mesa, em traço fino, com o céu do momento atrás: o sol nascendo, o sol alto ou a lua. */
function DayScene({ part, day }: { part: DayPart; day: number }) {
  return (
    <svg
      viewBox="0 0 360 220"
      aria-hidden
      className="h-auto w-full max-w-90 fill-none stroke-primary"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path className="stroke-border" d="M28 196h304M96 210h168" />
      {part === 'morning' && (
        <>
          <path className="fill-primary/10" d="M236 196a42 42 0 0 1 84 0Z" />
          <path d="M278 140v-13M317.6 156.4l9.2-9.2" />
        </>
      )}
      {part === 'afternoon' && (
        <>
          <circle className="fill-primary/10" cx="262" cy="66" r="32" />
          <path d="M262 20V8M308 66h12M294.5 33.5l8.5-8.5M294.5 98.5l8.5 8.5M229.5 33.5 221 25" />
        </>
      )}
      {part === 'night' ? (
        <>
          <path className="fill-primary/10" d="M268 26a36 36 0 1 0 34 50 30 30 0 0 1-34-50Z" />
          <path d="M308 24v10M303 29h10M326 56v6M323 59h6" />
          <path className="stroke-border" d="M58 52v8M54 56h8M92 84v6M89 87h6" />
        </>
      ) : (
        <path
          className="stroke-border"
          d="M38 84h52a11 11 0 0 0 1-22 17 17 0 0 0-32-6 14 14 0 0 0-21 6 11 11 0 0 0 0 22Z"
        />
      )}
      {/* A folha cobre parte do céu: o fundo é o da página. */}
      <rect className="fill-background" x="118" y="52" width="124" height="144" rx="14" />
      <path className="fill-primary/10" d="M118 88V66a14 14 0 0 1 14-14h96a14 14 0 0 1 14 14v22Z" />
      <path d="M152 42v20M208 42v20" />
      <text
        x="180"
        y="160"
        textAnchor="middle"
        fontSize={56}
        className="fill-foreground stroke-none font-heading font-semibold"
      >
        {day}
      </text>
      <path className="fill-background" d="M50 164h40v18a14 14 0 0 1-14 14H64a14 14 0 0 1-14-14Z" />
      <path d="M90 169h5a8 8 0 0 1 0 16h-5" />
      <path className="stroke-border" d="M63 153c-4-5 4-8 0-13M77 153c-4-5 4-8 0-13" />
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
      <DayScene part={part} day={Number(todayIso().slice(8))} />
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
