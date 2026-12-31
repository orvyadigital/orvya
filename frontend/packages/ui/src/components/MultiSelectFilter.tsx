import { useId, useState, type ReactNode } from 'react';
import { SelectSearchControl } from '@orvya/ui/shadcn/select';
import { normalizeOption } from '@orvya/ui/shadcn/option-search';
import { type Option } from './Form';
import { FilterCheckboxGroup } from './Popover';

export interface MultiSelectFilterProps {
  label: string;
  title?: string;
  value: string[];
  options: Option[];
  /** Recebe a seleção a cada caixa marcada ou desmarcada. */
  onChange: (value: string[]) => void;
  icon?: ReactNode;
  className?: string;
  emptyLabel?: string;
  'aria-label'?: string;
}

export function MultiSelectFilter({
  label,
  title = label,
  value,
  options,
  onChange,
  icon,
  className,
  emptyLabel = 'Nenhuma opção disponível.',
  'aria-label': ariaLabel,
}: MultiSelectFilterProps) {
  const [query, setQuery] = useState('');
  const id = useId();
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const term = normalizeOption(query);
  const visible = options.filter((option) => normalizeOption(option.label).includes(term));
  const summary = !value.length
    ? 'Todos'
    : value.length === 1
      ? (options.find((option) => option.value === value[0])?.label ?? '1 selecionado')
      : `${value.length} selecionados`;
  return (
    <SelectSearchControl
      open={open}
      displayValue={summary}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
      className={className}
      listProps={{ role: 'dialog', id, 'aria-label': title }}
      inputProps={{
        listId: id,
        'aria-label': ariaLabel ?? `${title}: ${summary}`,
        'aria-haspopup': 'dialog',
        value: query,
        placeholder: summary,
        leadingIcon: icon,
        onFocus: (event) => event.currentTarget.select(),
        onChange: (event) => {
          setQuery(event.currentTarget.value);
          setOpen(true);
        },
        onClick: () => setOpen(true),
        onKeyDown: (event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape' && open) {
            event.preventDefault();
            close();
          } else if (event.key === 'Enter' || event.key === 'ArrowDown' || (!open && event.key === ' ')) {
            event.preventDefault();
            if (open) {
              const panel = document.getElementById(id);
              const first =
                panel?.querySelector<HTMLElement>('[role="checkbox"]:not(:disabled)') ??
                panel?.querySelector('button:not(:disabled)');
              first?.focus();
            } else setOpen(true);
          }
        },
      }}
    >
      <div className="p-4">
        <FilterCheckboxGroup
          title={title}
          options={visible}
          selected={value}
          onChange={onChange}
          empty={options.length ? 'Nenhuma opção encontrada' : emptyLabel}
        />
      </div>
    </SelectSearchControl>
  );
}
