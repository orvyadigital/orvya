import type { CSSProperties, ReactNode } from 'react';
import { ACTIVITY_TYPES, type ActivityType } from '@orvya/shared';
import { Avatar, Checkbox, Icon, MiniCalendar } from '@orvya/ui';
import { Button as ShadButton } from '@orvya/ui/shadcn/button';
import { cn } from '@orvya/ui/lib/utils';
import { TYPE_COLOR, TYPE_PLURAL } from '@/lib/activityAppearance';

const row =
  'flex h-8 w-full items-center justify-start gap-2.5 rounded-full px-2 text-left text-sm font-normal hover:bg-muted';

/** O Checkbox do Orvya na cor com que o tipo aparece na grade, no lugar do azul. */
const checkboxColor = (color: string) =>
  ({
    color,
    ['--primary-action' as string]: color,
    ['--primary-foreground' as string]: 'var(--background)',
  }) as CSSProperties;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-0.5">
      <p className="m-0 px-2 pb-1 text-xs text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

/**
 * Coluna à esquerda do calendário (31/12/2026): o mês para navegar, com o período aberto em destaque, o que aparece na
 * grade e as pessoas. Grava nos mesmos filtros do "Filtrar"; abaixo de 1280 px, quem navega é o período da barra. Com
 * `content` (o "Calendário de conteúdo"), dá lugar a ele, mais largo, e aparece em qualquer largura.
 */
export function CalendarSidePanel({
  open,
  date,
  range,
  onDate,
  types,
  onTypes,
  holidays,
  onHolidays,
  members,
  people,
  onPeople,
  content,
  home,
}: {
  open: boolean;
  date: string;
  range?: { from: string; to: string };
  onDate: (iso: string) => void;
  types: ActivityType[];
  onTypes: (types: ActivityType[]) => void;
  holidays: boolean;
  onHolidays: (shown: boolean) => void;
  members: { id: string; name: string; me: boolean }[];
  people: string[];
  onPeople: (people: string[]) => void;
  content?: ReactNode;
  /** No Início, os limites são os da largura do bloco. */
  home?: boolean;
}) {
  return (
    // Abre e recolhe pela largura, com os 24 px até a grade dentro dela; o conteúdo não se espreme no caminho. Recolhido,
    // fica fora do Tab e dos leitores de tela.
    <aside
      aria-label="Painel do calendário"
      inert={!open}
      data-state={open ? 'open' : 'closed'}
      className={cn(
        'shrink-0 overflow-hidden transition-[width,opacity,visibility] duration-200 ease-out motion-reduce:transition-none',
        // Só sem lugar ao lado (um embaixo do outro) ele some de uma vez: ao lado, a largura anima, como na grade.
        !(open && content) && (home ? '@max-[720px]/block:hidden' : 'max-xl:hidden'),
        content &&
          (home
            ? '@[720px]/block:sticky @[720px]/block:top-[calc(var(--shell-top-offset)+var(--shell-header-h)+1rem)]'
            : 'xl:sticky xl:top-[calc(var(--shell-top-offset)+var(--shell-header-h)+1rem)]'),
        !open
          ? 'invisible w-0 opacity-0'
          : content
            ? home
              ? 'w-full @[720px]/block:w-83'
              : 'w-full xl:w-91'
            : 'w-62',
      )}
    >
      {content ? (
        <div className={home ? 'w-full @[720px]/block:w-72' : 'w-full xl:w-80'}>{content}</div>
      ) : (
        <div className="flex w-56 flex-col gap-5 [&_.rdp-root]:px-0 [&_.rdp-root]:pt-0">
          <MiniCalendar value={date} range={range} onSelect={onDate} />
          <Section title="Mostrar">
            <div className="flex flex-col gap-3 px-2 pt-1">
              {ACTIVITY_TYPES.map((type) => (
                <Checkbox
                  key={type}
                  label={TYPE_PLURAL[type]}
                  style={checkboxColor(TYPE_COLOR[type])}
                  checked={types.includes(type)}
                  onCheckedChange={(checked) =>
                    onTypes(ACTIVITY_TYPES.filter((t) => (t === type ? checked === true : types.includes(t))))
                  }
                />
              ))}
              <Checkbox
                label="Feriados"
                style={checkboxColor('var(--muted-foreground)')}
                checked={holidays}
                onCheckedChange={(checked) => onHolidays(checked === true)}
              />
            </div>
          </Section>
          {members.length > 1 && (
            <Section title="Pessoas">
              <div className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
                {members.map((m) => {
                  const selected = people.includes(m.id);
                  return (
                    <ShadButton
                      key={m.id}
                      variant={null}
                      aria-pressed={selected}
                      className={cn(row, 'shrink-0', selected && 'bg-muted')}
                      onClick={() =>
                        onPeople(selected ? people.filter((id) => id !== m.id) : [...people, m.id])
                      }
                    >
                      <Avatar size="sm" name={m.name} me={m.me} decorative />
                      <span className="min-w-0 flex-1 truncate">{m.me ? `${m.name} (eu)` : m.name}</span>
                      {selected && <Icon name="check" className="shrink-0" />}
                    </ShadButton>
                  );
                })}
              </div>
            </Section>
          )}
        </div>
      )}
    </aside>
  );
}
