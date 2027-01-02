import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDownIcon, Funnel, PlusIcon, X } from '@orvya/ui/icons';
import { Button } from '@orvya/ui/shadcn/button';
import { normalizeOption } from '@orvya/ui/shadcn/option-search';
import { cn } from '@orvya/ui/lib/utils';
import { IconButton } from './Button';
import { CORNER_COUNTER, Counter } from './Chips';
import { Checkbox, RadioGroup, TextInput } from './Form';
import { DateInput } from './MaskedInput';
import { Dropdown, Popover } from './Popover';
import { Tooltip } from './Tooltip';

/*
 * Filtros das páginas (31/12/2026, pedido do dono; antes, um painel único com Cancelar e Aplicar). O "Filtrar" desliza uma
 * linha logo abaixo da barra, que empurra a lista. Cada filtro é um botão de texto com o próprio painel, e a escolha vale
 * na hora. Os aplicados ganham fundo cinza, mostram o valor e um "×" e, ao fechar o painel, vão para o começo da linha.
 */

export interface FilterOption {
  value: string;
  label: string;
  count?: number;
}

/** Um filtro de opções: escolha única ou várias (valor separado por vírgulas). */
export interface FilterGroup {
  key: string;
  title: string;
  options: FilterOption[];
  multiple?: boolean;
  /** Na lista do "Adicionar filtro" (`FilterPills`). */
  icon?: ReactNode;
  /** Opção que limpa o grupo (escolha única), no topo: ex. "Todas as situações". Padrão: "Todos". */
  allLabel?: string;
}

/** Um filtro da linha. */
export interface FilterField {
  key: string;
  title: string;
  icon?: ReactNode;
  /** O que está em vigor, em texto ("Atrasadas"); vazio quando o filtro não está aplicado. */
  value?: string;
  /** Tira só este filtro (o "×"). */
  onClear?: () => void;
  /** Campos do painel, que mudam o filtro na hora. Sem eles, o filtro só aparece quando aplicado, para poder ser tirado. */
  children?: ReactNode;
}

/** Pesquisa dentro do painel só nas listas longas. */
const SEARCH_FROM = 8;
/** Acima disto, a lista se divide em colunas. */
const COLUMNS_FROM = 12;

const describeOption = (option: FilterOption) =>
  `${option.label}${option.count !== undefined ? ` (${option.count.toLocaleString('pt-BR')})` : ''}`;

function OptionList<T extends FilterOption>({
  label,
  options,
  children,
}: {
  label: string;
  options: readonly T[];
  children: (visible: readonly T[], searching: boolean) => ReactNode;
}) {
  const [query, setQuery] = useState('');
  const term = normalizeOption(query);
  const visible = term ? options.filter((option) => normalizeOption(option.label).includes(term)) : options;
  return (
    <>
      {options.length >= SEARCH_FROM && (
        <TextInput
          type="search"
          autoComplete="off"
          placeholder="Pesquisar"
          aria-label={`Pesquisar em ${label}`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      {visible.length ? (
        // A lista aparece inteira: a longa se divide em colunas (listing.css), e o painel alarga em vez de rolar.
        <div data-filter-options={options.length > COLUMNS_FROM ? 'columns' : ''}>
          {children(visible, !!term)}
        </div>
      ) : (
        <span
          data-filter-options={options.length > COLUMNS_FROM ? undefined : ''}
          className="text-sm text-muted-foreground"
        >
          Nenhuma opção encontrada
        </span>
      )}
    </>
  );
}

/** Escolha única, aplicada na hora. */
export function FilterChoice({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly FilterOption[];
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <OptionList label={label} options={options}>
      {(visible) => (
        <RadioGroup
          ariaLabel={label}
          vertical
          value={value}
          options={visible.map((option) => ({ value: option.value, label: describeOption(option) }))}
          onChange={onChange}
        />
      )}
    </OptionList>
  );
}

/** Várias escolhas, aplicadas na hora; nenhuma marcada é o mesmo que sem filtro. */
export function FilterChecklist({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  /** `content` desenha a opção de outro jeito (ex.: a etiqueta com a cor dela); a pesquisa usa o `label`. */
  options: readonly (FilterOption & { content?: ReactNode })[];
  value: readonly string[];
  onChange: (next: string[]) => void;
}) {
  const all = options.length > 0 && options.every((option) => value.includes(option.value));
  return (
    <OptionList label={label} options={options}>
      {(visible, searching) => (
        <div role="group" aria-label={label} className="flex flex-col gap-3">
          {options.length > 2 && !searching && (
            <Checkbox
              label="Selecionar tudo"
              checked={all}
              indeterminate={!all && value.length > 0}
              onCheckedChange={(checked) =>
                onChange(checked === true ? options.map((option) => option.value) : [])
              }
            />
          )}
          {visible.map((option) => (
            <Checkbox
              key={option.value}
              label={option.content ?? describeOption(option)}
              checked={value.includes(option.value)}
              onCheckedChange={(checked) =>
                onChange(
                  checked === true
                    ? [...value, option.value]
                    : value.filter((current) => current !== option.value),
                )
              }
            />
          ))}
        </div>
      )}
    </OptionList>
  );
}

const publishable = (day: string | null) => !day || /^\d{4}-\d{2}-\d{2}$/.test(day);

/** Período com data inicial e final. A data digitada só vale quando está completa. */
export function FilterPeriod({
  label,
  from,
  to,
  onChange,
}: {
  label: string;
  from: string | null;
  to: string | null;
  onChange: (next: { from: string | null; to: string | null }) => void;
}) {
  const [draft, setDraft] = useState({ from, to });
  useEffect(() => setDraft({ from, to }), [from, to]);
  const set = (patch: Partial<typeof draft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (publishable(next.from) && publishable(next.to))
      onChange({ from: next.from || null, to: next.to || null });
  };
  return (
    <div className="grid grid-cols-2 gap-2">
      <DateInput
        aria-label={`${label}: a partir de`}
        placeholder="De"
        value={draft.from}
        onChange={(day) => set({ from: day })}
      />
      <DateInput
        aria-label={`${label}: até`}
        placeholder="Até"
        value={draft.to}
        onChange={(day) => set({ to: day })}
      />
    </div>
  );
}

function groupText(group: FilterGroup, raw: string) {
  const chosen = group.multiple ? raw.split(',').filter(Boolean) : [raw];
  return chosen
    .map((item) => group.options.find((option) => option.value === item)?.label ?? item)
    .join(', ');
}

function groupField(
  group: FilterGroup,
  value: Record<string, string | undefined>,
  onChange: (next: string) => void,
): FilterField {
  const raw = value[group.key] ?? '';
  return {
    key: group.key,
    title: group.title,
    icon: group.icon,
    value: raw ? groupText(group, raw) : '',
    onClear: () => onChange(''),
    children: group.multiple ? (
      <FilterChecklist
        label={group.title}
        options={group.options}
        value={raw.split(',').filter(Boolean)}
        onChange={(next) => onChange(next.join(','))}
      />
    ) : (
      <FilterChoice
        label={group.title}
        options={
          group.options.some((option) => option.value === '')
            ? group.options
            : [{ value: '', label: group.allLabel ?? 'Todos' }, ...group.options]
        }
        value={raw}
        onChange={onChange}
      />
    ),
  };
}

function FilterItem({
  field,
  open,
  onToggle,
  onClose,
}: {
  field: FilterField;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const id = useId();
  const text = field.value ? `${field.title}: ${field.value}` : field.title;
  return (
    <div data-filter-item="" data-applied={field.value ? '' : undefined}>
      {field.children ? (
        <Button
          ref={anchor}
          type="button"
          variant="ghost"
          size="sm"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          className={cn(
            'min-w-0 shrink gap-1.5 rounded-full! px-3.5 font-semibold! text-foreground hover:text-foreground hover:no-underline',
            field.value && field.onClear && 'pr-1.5',
          )}
          onClick={onToggle}
        >
          <span className="max-w-80 truncate">{text}</span>
          <ChevronDownIcon aria-hidden />
        </Button>
      ) : (
        <span className="max-w-80 truncate px-3.5 text-sm font-semibold">{text}</span>
      )}
      {field.value && field.onClear && (
        <IconButton
          label={`Remover ${text}`}
          size="icon-xs"
          className="no-fill mr-1.5 rounded-full! bg-transparent!"
          onClick={() => {
            // O "×" some com o filtro: o foco fica no botão dele.
            anchor.current?.focus({ preventScroll: true });
            field.onClear?.();
          }}
        >
          <X aria-hidden />
        </IconButton>
      )}
      {field.children && (
        <Popover
          variant="filter"
          anchor={anchor}
          id={id}
          open={open}
          onClose={onClose}
          trapFocus
          role="dialog"
          label={field.title}
          sideOffset={8}
          className="w-auto duration-200 motion-safe:data-[state=open]:slide-in-from-top-1"
        >
          <div data-filter-panel="" data-filter-field="" className="flex flex-col gap-3 p-4">
            {field.children}
          </div>
        </Popover>
      )}
    </div>
  );
}

/**
 * Os filtros lado a lado, cada um com o próprio painel. É a linha que o `FilterButton` abre; sozinho, serve às telas com
 * poucos filtros, sempre à vista (painéis de estatísticas). `onClear` mostra o "Limpar filtros" no fim da linha.
 */
export function FilterItems({
  fields,
  onClear,
  className,
}: {
  fields: FilterField[];
  onClear?: () => void;
  className?: string;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const shown = fields.filter((field) => field.children || field.value);
  const applied = shown
    .filter((field) => field.value)
    .map((field) => field.key)
    .join(' ');
  // Com um painel aberto a ordem não muda: o botão em uso não pode sair do lugar.
  const [lead, setLead] = useState(applied);
  useEffect(() => {
    if (openKey === null) setLead(applied);
  }, [openKey, applied]);
  const leading = lead.split(' ');
  const first = shown.filter((field) => leading.includes(field.key));
  const rest = shown.filter((field) => !leading.includes(field.key));
  const item = (field: FilterField) => (
    <FilterItem
      key={field.key}
      field={field}
      open={openKey === field.key}
      onToggle={() => setOpenKey((current) => (current === field.key ? null : field.key))}
      onClose={() => setOpenKey((current) => (current === field.key ? null : current))}
    />
  );
  return (
    <div data-filter-items="" className={cn('flex min-w-0 flex-wrap items-center gap-2', className)}>
      {first.map(item)}
      {first.length > 0 && rest.length > 0 && (
        <span key="divider" aria-hidden className="h-5 w-px shrink-0 bg-border" />
      )}
      {rest.map(item)}
      {applied && onClear && shown.length > 1 && (
        <Button
          key="clear"
          type="button"
          variant="ghost"
          size="sm"
          className="px-2 font-normal text-foreground hover:text-foreground"
          onClick={onClear}
        >
          Limpar filtros
        </Button>
      )}
    </div>
  );
}

export interface FilterButtonProps {
  /** Nome da linha de filtros para leitores de tela (ex.: "Filtros dos contatos"). */
  title: string;
  className?: string;
  /** Filtros de opções, com os valores em `value`. */
  groups?: FilterGroup[];
  value?: Record<string, string | undefined>;
  /** Recebe os valores de todos os `groups` a cada escolha. */
  onApply?: (next: Record<string, string>) => void;
  /** Filtros com campos próprios (pessoa, período, escritório), depois dos `groups`. */
  fields?: FilterField[];
  /** Tira todos os filtros de uma vez. Com `fields`, sem ele não há "Limpar filtros". */
  onClear?: () => void;
  /** Só o funil, com a quantidade no canto; a linha começa fechada mesmo com filtros aplicados. */
  iconOnly?: boolean;
}

/** Os filtros de opções e os de campos próprios, na ordem em que aparecem. */
function allFields({
  groups = [],
  value = {},
  onApply,
  fields = [],
}: Pick<FilterButtonProps, 'groups' | 'value' | 'onApply' | 'fields'>): FilterField[] {
  const current = Object.fromEntries(groups.map((group) => [group.key, value[group.key] ?? '']));
  return [
    ...groups.map((group) =>
      groupField(group, value, (next) => onApply?.({ ...current, [group.key]: next })),
    ),
    ...fields,
  ];
}

/**
 * Filtros sempre à vista, no método da Intercom (02/01/2027, pedido do dono): só os aplicados aparecem, cada um na própria pílula,
 * e o "Adicionar filtro" lista os que faltam. O escolhido já abre o painel; fechado sem valor, some. `children` fica no fim.
 */
export function FilterPills({
  title,
  className,
  children,
  ...filters
}: Omit<FilterButtonProps, 'iconOnly' | 'onClear'> & { children?: ReactNode }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const all = allFields(filters);
  const shown = all.filter((field) => field.value || field.key === openKey);
  const rest = all.filter((field) => field.children && !shown.includes(field));
  return (
    <div
      role="group"
      aria-label={title}
      data-filter-pills=""
      className={cn('flex min-w-0 flex-wrap items-center gap-2', className)}
    >
      {shown.map((field) => (
        <FilterItem
          key={field.key}
          field={field}
          open={openKey === field.key}
          onToggle={() => setOpenKey((current) => (current === field.key ? null : field.key))}
          onClose={() => setOpenKey((current) => (current === field.key ? null : current))}
        />
      ))}
      {rest.length > 0 && (
        <Dropdown
          trigger={(props) => (
            <Button type="button" variant="link" size="sm" className="px-2" {...props}>
              <PlusIcon aria-hidden />
              Adicionar filtro
            </Button>
          )}
          items={rest.map((field) => ({
            label: field.title,
            icon: field.icon,
            onClick: () => setOpenKey(field.key),
          }))}
        />
      )}
      {children}
    </div>
  );
}

/**
 * "Filtrar" de uma página: abre e fecha a linha de filtros, que ocupa a largura toda da barra, logo abaixo dela (a barra
 * precisa quebrar linha, como a `page-toolbar`). Com filtros aplicados, mostra quantos são e já começa aberta.
 */
export function FilterButton({
  title,
  className,
  groups = [],
  value = {},
  onApply,
  fields = [],
  onClear,
  iconOnly,
}: FilterButtonProps) {
  const id = useId();
  const all = allFields({ groups, value, onApply, fields });
  const count = all.filter((field) => field.value).length;
  const [open, setOpen] = useState(count > 0 && !iconOnly);
  const label = count === 0 ? 'Filtrar' : `${count === 1 ? 'Filtro' : 'Filtros'} (${count})`;
  return (
    <>
      <Tooltip content={iconOnly ? label : undefined}>
        <Button
          type="button"
          variant="filter"
          size={iconOnly ? 'icon-sm' : 'sm'}
          data-filter-trigger=""
          aria-label={iconOnly ? label : undefined}
          aria-expanded={open}
          aria-controls={id}
          className={cn(iconOnly && 'relative', className)}
          onClick={() => setOpen((shown) => !shown)}
        >
          <Funnel aria-hidden />
          {iconOnly
            ? count > 0 && (
                <span aria-hidden className="absolute -top-1 -right-1 flex">
                  <Counter value={count} tone="neutral" className={CORNER_COUNTER} />
                </span>
              )
            : label}
        </Button>
      </Tooltip>
      <div
        id={id}
        role="group"
        aria-label={title}
        data-filter-row=""
        data-state={open ? 'open' : 'closed'}
        inert={!open}
      >
        <FilterItems
          fields={all}
          onClear={
            onClear ??
            (fields.length
              ? undefined
              : () => onApply?.(Object.fromEntries(groups.map((group) => [group.key, '']))))
          }
        />
      </div>
    </>
  );
}
