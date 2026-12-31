import { Button, PageTitle } from '@orvya/ui';
import { todayIso } from '@/lib/format';
import { useGreeting } from '@/lib/greeting';
import { DayScene } from './HomeScenes';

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
