import type { CSSProperties, ReactNode } from 'react';
import { ACTIVITY_TYPES, type ActivityType } from '@orvya/shared';
import { Avatar, Icon, MiniCalendar } from '@orvya/ui';
import { Button as ShadButton } from '@orvya/ui/shadcn/button';
import { cn } from '@orvya/ui/lib/utils';
import { TYPE_COLOR, TYPE_PLURAL } from '@/lib/activityAppearance';

const row =
  'flex h-8 w-full items-center justify-start gap-2.5 rounded-full px-2 text-left text-sm font-normal hover:bg-muted';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex flex-col gap-0.5">
      <p className="m-0 px-2 pb-1 text-xs text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

/** Agenda ligada ou desligada: o quadrado traz a cor com que ela aparece na grade. */
function Layer({
  label,
  color,
  checked,
  onChange,
}: {
  label: string;
  color: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <ShadButton
      variant={null}
      role="checkbox"
      aria-checked={checked}
      className={row}
      onClick={() => onChange(!checked)}
    >
      <span
        aria-hidden
        className={cn(
          'grid size-4 shrink-0 place-items-center rounded-[5px] border border-(--layer-color) text-background',
          checked && 'bg-(--layer-color)',
        )}
        style={{ ['--layer-color' as string]: color } as CSSProperties}
      >
        {checked && <Icon name="check" size="xs" />}
      </span>
      <span className={cn('min-w-0 truncate', !checked && 'text-muted-foreground')}>{label}</span>
    </ShadButton>
  );
}

/**
 * Coluna à esquerda do calendário (31/12/2026): o mês para navegar, com o período aberto em destaque, o que aparece na
 * grade e as pessoas. Grava nos mesmos filtros do "Filtrar"; abaixo de 1280 px, quem navega é o período da barra.
 */
export function CalendarSidePanel({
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
}: {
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
}) {
  return (
    <aside
      aria-label="Painel do calendário"
      className="flex w-56 shrink-0 flex-col gap-5 max-xl:hidden [&_.rdp-root]:px-0 [&_.rdp-root]:pt-0"
    >
      <MiniCalendar value={date} range={range} onSelect={onDate} />
      <Section title="Mostrar">
        {ACTIVITY_TYPES.map((type) => (
          <Layer
            key={type}
            label={TYPE_PLURAL[type]}
            color={TYPE_COLOR[type]}
            checked={types.includes(type)}
            onChange={(checked) =>
              onTypes(ACTIVITY_TYPES.filter((t) => (t === type ? checked : types.includes(t))))
            }
          />
        ))}
        <Layer label="Feriados" color="var(--muted-foreground)" checked={holidays} onChange={onHolidays} />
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
                  onClick={() => onPeople(selected ? people.filter((id) => id !== m.id) : [...people, m.id])}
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
    </aside>
  );
}
