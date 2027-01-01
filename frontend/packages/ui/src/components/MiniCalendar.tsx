import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { ptBR } from 'react-day-picker/locale';
import { Calendar, CalendarDayButton } from '@orvya/ui/shadcn/calendar';
import { Button } from '@orvya/ui/shadcn/button';
import { brToIso, isoToBr, isClockTime, masks } from '../masks';
import { Input } from '@orvya/ui/shadcn/input';
import { Switch } from '@orvya/ui/shadcn/switch';
import { cn } from '@orvya/ui/lib/utils';
import { CORNER_COUNTER, Counter } from './Chips';

export const CalendarTimeZone = createContext('America/Sao_Paulo');
const DOW = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const pad = (n: number) => String(n).padStart(2, '0');
const isoOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Datas do calendário são locais ao meio-dia, para que o ISO não mude com o horário de verão. */
const dateOf = (iso: string) => new Date(`${iso}T12:00:00`);
const monthOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
const plural = (count: number) => (count === 1 ? '1 compromisso' : `${count} compromissos`);

/** Título à esquerda e setas à direita (31/12/2026, pedido do dono); as demais peças seguem o Calendar do shadcn. */
const CLASS_NAMES = {
  nav: 'absolute right-0 top-0 flex items-center',
  month_caption: 'flex h-(--cell-size) w-full items-center pr-[calc(var(--cell-size)*2)] pl-2',
  caption_label: 'text-sm font-semibold whitespace-nowrap select-none',
  week: 'mt-0.5 flex w-full',
};
const LG_CLASS_NAMES = {
  nav: 'absolute right-0 top-0 flex items-center gap-1 [&_button]:hover:bg-transparent dark:[&_button]:hover:bg-transparent',
  month_caption: 'flex h-(--cell-size) w-full items-center pr-[calc(var(--cell-size)*2)]',
  caption_label: 'flex items-start gap-0.5 text-lg font-normal whitespace-nowrap select-none',
  weekday: 'flex-1 text-xs font-medium capitalize text-muted-foreground select-none',
  week: 'mt-2 flex w-full gap-1',
  weekdays: 'flex gap-1',
};

/** Tamanho e contagens chegam por contexto: os componentes do DayPicker precisam manter a identidade entre renders. */
const CalendarLook = createContext<{
  large: boolean;
  counts?: Record<string, number>;
  total: number;
  showMonthCount: boolean;
}>({ large: false, total: 0, showMonthCount: true });

/** Dia com os mesmos atributos do legado: `data-date` (ISO), `aria-pressed` e `aria-current`. */
function DayButton({ children, className, ...props }: ComponentProps<typeof CalendarDayButton>) {
  const { day, modifiers } = props;
  const { large, counts } = useContext(CalendarLook);
  const iso = isoOf(day.date);
  const count = modifiers.outside ? 0 : (counts?.[iso] ?? 0);
  return (
    <CalendarDayButton
      {...props}
      className={cn(
        className,
        // No Início, o dia fica em 400, como na agenda; no seletor, em 500, para se destacar dos dias da semana.
        large
          ? 'mx-auto size-8 min-w-0 text-sm [&>[data-slot=button-label]]:text-sm'
          : 'text-sm font-medium! [&>[data-slot=button-label]]:text-sm',
        modifiers.outside && !modifiers.today && !modifiers.selected && 'text-muted-foreground/70',
        // Último dia do período, cheio como o primeiro.
        modifiers.finish &&
          !modifiers.today &&
          'bg-primary-action text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground dark:hover:bg-primary-hover dark:hover:text-primary-foreground',
      )}
      data-date={iso}
      aria-pressed={!!modifiers.selected || !!modifiers.finish}
    >
      {children}
      {/* Contador do canto do dia, no neutro do Counter: a quantidade informa, sem o alarme do vermelho em todo o mês. */}
      {count > 0 && (
        <Counter
          value={count}
          tone="neutral"
          className={cn('pointer-events-none absolute -top-1.5 -right-1.5 z-10', CORNER_COUNTER)}
        />
      )}
    </CalendarDayButton>
  );
}

/** Mês por extenso com o total de compromissos do mês. */
function CaptionLabel({ children, ...props }: ComponentProps<'span'>) {
  const { total, showMonthCount } = useContext(CalendarLook);
  return (
    <span {...props}>
      {children}
      {showMonthCount && total > 0 && (
        <>
          <Counter value={total} tone="neutral" />
          <span className="sr-only">{total === 1 ? 'compromisso' : 'compromissos'} no mês</span>
        </>
      )}
    </span>
  );
}

interface Shortcut {
  label: string;
  iso: string | null;
}

/** Linha do seletor: o nome à esquerda e o interruptor ou a data à direita. */
const rowClass =
  'flex h-8 w-full items-center justify-between gap-3 rounded-control-md px-2 text-left text-sm text-foreground outline-none hover:bg-muted';

/** Bloco de linhas do seletor, separado do que vem acima por uma divisória. */
function Rows({ children }: { children: ReactNode }) {
  return <div className="border-t border-border p-1.5">{children}</div>;
}

function ActionRow({ hint, className, children, ...props }: ComponentProps<'button'> & { hint?: string }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        rowClass,
        'cursor-pointer focus-visible:ring-2 focus-visible:ring-ring/30 disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
    >
      {children}
      {hint && (
        <span aria-hidden className="text-xs text-muted-foreground tabular">
          {hint}
        </span>
      )}
    </button>
  );
}

function SwitchRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className={cn(rowClass, 'cursor-pointer')}>
      {label}
      <Switch size="sm" checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

function ShortcutRows({
  shortcuts,
  disabled,
  onSelect,
}: {
  shortcuts: Shortcut[];
  disabled?: (iso: string) => boolean;
  onSelect: (iso: string) => void;
}) {
  return shortcuts.map(
    ({ label, iso }) =>
      iso && (
        <ActionRow
          key={label}
          hint={isoToBr(iso).slice(0, 5)}
          disabled={disabled?.(iso)}
          onClick={() => onSelect(iso)}
        >
          {label}
        </ActionRow>
      ),
  );
}

const fieldClass = 'h-(--control-h-sm) px-2 tabular';
const onEnter = (run?: () => void) => (event: KeyboardEvent<HTMLInputElement>) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  run?.();
};

/** Data do seletor. Enquanto o texto não forma uma data, sai `null`. */
function DayField({
  label,
  value,
  onChange,
  onSubmit,
  onFocus,
}: {
  label: string;
  value: string | null;
  onChange: (day: string | null) => void;
  onSubmit?: () => void;
  onFocus?: () => void;
}) {
  const [text, setText] = useState(() => isoToBr(value));
  useEffect(() => {
    if (value) setText(isoToBr(value));
  }, [value]);
  return (
    <Input
      aria-label={label}
      aria-invalid={(text.length === 10 && !brToIso(text)) || undefined}
      inputMode="numeric"
      placeholder="dd/mm/aaaa"
      className={fieldClass}
      value={text}
      onFocus={onFocus}
      onKeyDown={onEnter(onSubmit)}
      onChange={(event) => {
        const next = masks.date(event.currentTarget.value);
        setText(next);
        onChange(brToIso(next));
      }}
    />
  );
}

function ClockField({
  label,
  value,
  required,
  onChange,
  onSubmit,
}: {
  label: string;
  value: string;
  required?: boolean;
  onChange: (clock: string) => void;
  onSubmit?: () => void;
}) {
  return (
    <Input
      aria-label={label}
      aria-invalid={(value.length === 5 && !isClockTime(value)) || undefined}
      inputMode="numeric"
      placeholder="hh:mm"
      required={required}
      className={fieldClass}
      value={value}
      onKeyDown={onEnter(onSubmit)}
      onChange={(event) => onChange(masks.time(event.currentTarget.value))}
    />
  );
}

/**
 * Largura do seletor com campos: a do mês (7 dias de 32 px e as margens), com folga para a barra de rolagem. Sem ela, a
 * largura natural dos campos de texto alargava o painel.
 */
const pickerWidth = 'w-64 max-w-full';

/** Campos no alto do seletor, separados do mês por uma divisória. */
function Fields({ children }: { children: ReactNode }) {
  return <div className="grid gap-2 border-b border-border p-3">{children}</div>;
}

/** "Aplicar" só em texto, como nos modais (styles/global.css, `data-text-actions`). Fica à vista se o painel rolar. */
function ApplyRow({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
  return (
    <div
      data-text-actions=""
      className="sticky bottom-0 z-20 flex justify-end border-t border-border bg-popover px-3 py-2"
    >
      <Button type="button" size="xs" disabled={disabled} onClick={onClick}>
        Aplicar
      </Button>
    </div>
  );
}

/**
 * Calendário mensal (Calendar do shadcn, pt-BR, semana começando no domingo). No seletor, na ordem: o campo da data
 * (`editable`), o mês e as linhas de atalho e de retirada da data.
 */
export function MiniCalendar({
  value,
  onSelect,
  shortcuts,
  min,
  max,
  size = 'default',
  counts,
  showMonthCount = true,
  onMonthChange,
  fill,
  range,
  rangeEnd,
  editable,
  onClear,
}: {
  /** Ocupa a largura do contêiner, com a grade centralizada (no calendário com horário, mais largo que a grade). */
  fill?: boolean;
  /** Mostra o campo da data acima do mês; o que se digita só vale no Enter ou no "Aplicar". */
  editable?: boolean;
  /** Mostra "Apagar data", quando a data é opcional. */
  onClear?: () => void;
  value: string | null;
  onSelect: (iso: string) => void;
  shortcuts?: Shortcut[];
  size?: 'default' | 'lg';
  min?: string;
  max?: string;
  /** Marcadores por dia (ISO), somados no título do mês. */
  counts?: Record<string, number>;
  /** Mostra o contador de compromissos ao lado do mês e ano. */
  showMonthCount?: boolean;
  /** Período aberto na tela (ISO), numa faixa cinza atrás dos dias. */
  range?: { from: string; to: string };
  /** O último dia do período aparece escolhido, como o primeiro (evento de vários dias). */
  rangeEnd?: boolean;
  /** Recebe o mês visível (`AAAA-MM`). */
  onMonthChange?: (month: string) => void;
}) {
  const zone = useContext(CalendarTimeZone);
  // "Hoje" segue o fuso do escritório/usuário, não o do navegador.
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const shown = editable ? draft : value;
  const selected = shown && Number.isFinite(dateOf(shown).getTime()) ? dateOf(shown) : undefined;
  const [month, setMonth] = useState(() => monthOf(selected ?? dateOf(today)));
  useEffect(() => {
    if (!shown) return;
    const date = dateOf(shown);
    if (Number.isFinite(date.getTime())) setMonth(monthOf(date));
  }, [shown]);
  useEffect(() => {
    onMonthChange?.(isoOf(month).slice(0, 7));
  }, [month, onMonthChange]);
  const outsideLimits = (iso: string) => (min !== undefined && iso < min) || (!!max && iso > max);
  const inRange = (day: Date) => !!range && isoOf(day) >= range.from && isoOf(day) <= range.to;
  const large = size === 'lg';
  const prefix = `${isoOf(month).slice(0, 7)}-`;
  const total = Object.entries(counts ?? {}).reduce(
    (sum, [iso, count]) => (iso.startsWith(prefix) ? sum + count : sum),
    0,
  );
  const typed = !!draft && draft !== value && !outsideLimits(draft) ? draft : null;
  const applyTyped = () => typed && onSelect(typed);
  return (
    <div className={cn('max-w-full select-none', editable ? pickerWidth : fill ? 'w-full' : 'w-fit')}>
      {editable && (
        <Fields>
          <DayField label="Data" value={draft} onChange={setDraft} onSubmit={applyTyped} />
        </Fields>
      )}
      <CalendarLook.Provider value={{ large, counts, total, showMonthCount }}>
        <Calendar
          className={cn(
            large
              ? '[--cell-size:--spacing(8)] min-[360px]:[--cell-size:--spacing(9)] p-3'
              : 'px-3 py-2 [--cell-size:--spacing(8)]',
            (fill || editable) && 'mx-auto w-fit',
          )}
          classNames={large ? LG_CLASS_NAMES : CLASS_NAMES}
          mode="single"
          locale={ptBR}
          weekStartsOn={0}
          fixedWeeks
          today={dateOf(today)}
          month={month}
          onMonthChange={setMonth}
          selected={selected}
          modifiers={
            range
              ? {
                  period: { from: dateOf(range.from), to: dateOf(range.to) },
                  // As pontas da faixa: as do período e as de cada linha.
                  periodStart: (day) => inRange(day) && (isoOf(day) === range.from || day.getDay() === 0),
                  periodEnd: (day) => inRange(day) && (isoOf(day) === range.to || day.getDay() === 6),
                  ...(rangeEnd ? { finish: dateOf(range.to) } : {}),
                }
              : undefined
          }
          modifiersClassNames={{
            period: 'rounded-none! bg-muted',
            periodStart: 'rounded-l-(--cell-radius)!',
            periodEnd: 'rounded-r-(--cell-radius)!',
          }}
          disabled={min || max ? (day) => outsideLimits(isoOf(day)) : undefined}
          // A seleção é publicada em todo clique (inclusive no dia já escolhido), como no legado.
          onSelect={() => undefined}
          onDayClick={(day, modifiers) => {
            if (!modifiers.disabled) onSelect(isoOf(day));
          }}
          labels={{
            labelPrevious: () => 'Mês anterior',
            labelNext: () => 'Próximo mês',
            labelDayButton: (date, modifiers) => {
              const label = date.toLocaleDateString('pt-BR', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              });
              const count = modifiers.outside ? 0 : counts?.[isoOf(date)];
              return count ? `${label}, ${plural(count)}` : label;
            },
          }}
          formatters={{
            formatCaption: (date) =>
              capitalize(
                large
                  ? `${date.toLocaleDateString('pt-BR', { month: 'long' })} ${date.getFullYear()}`
                  : date.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }),
              ),
            formatWeekdayName: (date) => DOW[date.getDay()],
          }}
          components={{ DayButton, CaptionLabel }}
        />
      </CalendarLook.Provider>
      {(!!shortcuts?.length || onClear) && (
        <Rows>
          {shortcuts && <ShortcutRows shortcuts={shortcuts} disabled={outsideLimits} onSelect={onSelect} />}
          {onClear && <ActionRow onClick={onClear}>Apagar data</ActionRow>}
        </Rows>
      )}
      {editable && typed && <ApplyRow onClick={applyTyped} />}
    </div>
  );
}

export interface CalendarTimeField {
  label: string;
  value: string;
  required?: boolean;
}

/** Mantém a data e os horários em edição até a confirmação no próprio calendário. */
export function DateTimeCalendar({
  value,
  shortcuts,
  timeFields,
  onApply,
  min,
  max,
}: {
  value: string | null;
  shortcuts?: Shortcut[];
  timeFields: CalendarTimeField[];
  min?: string;
  max?: string;
  onApply: (day: string, times: string[]) => void;
}) {
  const [day, setDay] = useState(value);
  const [times, setTimes] = useState(() => timeFields.map(({ value }) => (isClockTime(value) ? value : '')));
  const canApply =
    !!day &&
    !(min && day < min) &&
    !(max && day > max) &&
    timeFields.every((field, index) => (times[index] ? isClockTime(times[index]) : !field.required));
  const apply = () => {
    if (canApply && day) onApply(day, times);
  };
  return (
    <div className={pickerWidth}>
      <Fields>
        <div className="grid grid-cols-[minmax(0,1fr)_4.5rem] gap-2">
          <DayField label="Data" value={day} onChange={setDay} onSubmit={apply} />
          {timeFields.map((field, index) => (
            <ClockField
              key={field.label}
              label={field.label}
              required={field.required}
              value={times[index]}
              onChange={(clock) =>
                setTimes((current) => current.map((time, i) => (i === index ? clock : time)))
              }
              onSubmit={apply}
            />
          ))}
        </div>
      </Fields>
      <MiniCalendar fill value={day} onSelect={setDay} shortcuts={shortcuts} min={min} max={max} />
      <ApplyRow disabled={!canApply} onClick={apply} />
    </div>
  );
}

/** Período de um evento, em datas e horas civis. No dia inteiro, os horários não valem. */
export interface CalendarPeriod {
  day: string;
  startTime: string;
  endDay: string;
  endTime: string;
  allDay: boolean;
}
type PeriodDraft = Omit<CalendarPeriod, 'day' | 'endDay'> & { day: string | null; endDay: string | null };

const MINUTE = 60_000;
/** Conta entre datas e horas civis, sem fuso. */
const civil = (day: string, clock: string) => Date.parse(`${day}T${clock}:00Z`);
const isComplete = (period: PeriodDraft): period is CalendarPeriod =>
  !!period.day &&
  !!period.endDay &&
  (period.allDay || (isClockTime(period.startTime) && isClockTime(period.endTime)));
const isOrdered = (period: CalendarPeriod) =>
  period.allDay
    ? period.endDay >= period.day
    : civil(period.endDay, period.endTime) >= civil(period.day, period.startTime);

/**
 * Início de um evento, com "Incluir hora" e "Vários dias". Mudar o início leva o término junto, com a mesma duração, e a
 * hora do término só muda no formulário (31/12/2026, pedido do dono); nada é gravado antes do "Aplicar".
 */
export function PeriodCalendar({
  value,
  shortcuts,
  onApply,
}: {
  value: CalendarPeriod;
  shortcuts?: Shortcut[];
  onApply: (period: CalendarPeriod) => void;
}) {
  const [draft, setDraft] = useState<PeriodDraft>(value);
  const [several, setSeveral] = useState(value.endDay !== value.day);
  /** Com vários dias, qual das datas o próximo clique no mês escolhe. */
  const [target, setTarget] = useState<'start' | 'end'>('start');
  // Último período válido: dá a duração enquanto um campo está pela metade.
  const last = useRef(value);
  const update = (next: PeriodDraft) => {
    if (isComplete(next) && isOrdered(next)) last.current = next;
    setDraft(next);
  };
  const moveStart = (patch: Partial<Pick<PeriodDraft, 'day' | 'startTime'>>) => {
    const next = { ...draft, ...patch };
    const from = last.current;
    if (next.day && (next.allDay || isClockTime(next.startTime))) {
      const start = next.allDay ? '00:00' : next.startTime;
      const span = next.allDay
        ? civil(from.endDay, '00:00') - civil(from.day, '00:00')
        : civil(from.endDay, from.endTime) - civil(from.day, from.startTime);
      const end = new Date(civil(next.day, start) + Math.max(0, span)).toISOString();
      next.endDay = end.slice(0, 10);
      if (!next.allDay) next.endTime = end.slice(11, 16);
      // Num dia só, o término não passa da meia-noite.
      if (!several && next.endDay !== next.day) {
        next.endDay = next.day;
        if (!next.allDay) next.endTime = '23:59';
      }
    }
    update(next);
  };
  /** Num dia só, o término que ficaria antes do início passa para 30 minutos depois dele. */
  const endOn = (endDay: string | null) => {
    const next = { ...draft, endDay };
    if (isComplete(next) && next.endDay === next.day && !isOrdered(next)) {
      const end = new Date(civil(next.day, next.startTime) + 30 * MINUTE).toISOString();
      next.endTime = end.slice(0, 10) === next.day ? end.slice(11, 16) : '23:59';
    }
    update(next);
  };
  const setDays = (long: boolean) => {
    setSeveral(long);
    setTarget(long ? 'end' : 'start');
    const day = draft.day;
    if (!day) return;
    endOn(long ? addDaysIso(day, 1) : day);
  };
  const pick = (iso: string) => {
    if (several && target === 'end' && draft.day && iso >= draft.day) {
      endOn(iso);
      setTarget('start');
      return;
    }
    moveStart({ day: iso });
    if (several) setTarget('end');
  };
  const complete = isComplete(draft);
  const ordered = !complete || isOrdered(draft);
  const canApply = complete && ordered;
  const apply = () => {
    if (isComplete(draft) && isOrdered(draft)) onApply(draft);
  };
  return (
    <div className={pickerWidth}>
      <Fields>
        {/* A data e a hora na mesma linha, como no `DateTimeCalendar`; com vários dias, a do término embaixo. */}
        <div
          className={cn(
            'grid gap-2',
            draft.allDay ? several && 'grid-cols-2' : 'grid-cols-[minmax(0,1fr)_4.5rem]',
          )}
        >
          <DayField
            label={several ? 'Data de início' : 'Data'}
            value={draft.day}
            onChange={(day) => (day ? moveStart({ day }) : setDraft({ ...draft, day }))}
            onSubmit={apply}
            onFocus={() => setTarget('start')}
          />
          {!draft.allDay && (
            <ClockField
              label="Hora de início"
              required
              value={draft.startTime}
              onChange={(startTime) => moveStart({ startTime })}
              onSubmit={apply}
            />
          )}
          {several && (
            <DayField
              label="Data de término"
              value={draft.endDay}
              onChange={endOn}
              onSubmit={apply}
              onFocus={() => setTarget('end')}
            />
          )}
        </div>
        {!ordered && (
          <p role="alert" className="m-0 text-xs text-destructive">
            O término deve ser depois do início.
          </p>
        )}
      </Fields>
      <MiniCalendar
        fill
        value={draft.day}
        range={
          several && draft.day && draft.endDay && draft.endDay > draft.day
            ? { from: draft.day, to: draft.endDay }
            : undefined
        }
        rangeEnd
        onSelect={pick}
      />
      <Rows>
        <SwitchRow
          label="Incluir hora"
          checked={!draft.allDay}
          onChange={(timed) => update({ ...draft, allDay: !timed })}
        />
        <SwitchRow label="Vários dias" checked={several} onChange={setDays} />
      </Rows>
      {!!shortcuts?.length && (
        <Rows>
          <ShortcutRows shortcuts={shortcuts} onSelect={(day) => moveStart({ day })} />
        </Rows>
      )}
      <ApplyRow disabled={!canApply} onClick={apply} />
    </div>
  );
}

export const addDaysIso = (iso: string, n: number) => {
  const d = dateOf(iso);
  d.setDate(d.getDate() + n);
  return isoOf(d);
};
export const nextWeekdayIso = (weekday: number, from?: string) => {
  const d = from ? dateOf(from) : new Date();
  d.setDate(d.getDate() + ((7 + weekday - d.getDay()) % 7 || 7));
  return isoOf(d);
};
