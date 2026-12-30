import {
  useId,
  useLayoutEffect,
  useRef,
  type ComponentPropsWithoutRef,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Check } from '../icons';
import { cx } from './scope';

/** O aria-describedby do campo: o erro, se houver, ou a ajuda. */
export const fieldDescription = (id: string, error?: string | null, help?: string) =>
  error ? `${id}-error` : help ? `${id}-help` : undefined;

/** Moldura dos campos: rótulo ligado ao campo por `htmlFor` e, embaixo, o erro (no lugar da ajuda) ou a ajuda. */
export function UiField({
  label,
  error,
  help,
  required,
  htmlFor,
  children,
}: {
  label?: string;
  error?: string | null;
  help?: string;
  required?: boolean;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="ods-field-group">
      {label && (
        <label className="ods-label" htmlFor={htmlFor}>
          {label}
          {required && (
            <span className="text-danger-600" aria-hidden="true">
              {' *'}
            </span>
          )}
        </label>
      )}
      {children}
      {error ? (
        <p id={htmlFor && `${htmlFor}-error`} className="ods-error">
          {error}
        </p>
      ) : (
        help && (
          <p id={htmlFor && `${htmlFor}-help`} className="ods-help">
            {help}
          </p>
        )
      )}
    </div>
  );
}

/** Campo com `autofocus`: o cursor já está nele quando aparece, também na janela. */
function useAutofocus<T extends HTMLElement>(autofocus?: boolean) {
  const el = useRef<T>(null);
  useLayoutEffect(() => {
    if (autofocus) el.current?.focus({ preventScroll: !!el.current.closest('[role="dialog"]') });
    // só ao aparecer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return el;
}

interface TextProps {
  label?: string;
  error?: string | null;
  help?: string;
  autofocus?: boolean;
  value: string;
  onChange: (value: string) => void;
}

/** O que o campo de uma linha e o de texto longo têm em comum: a moldura e os atributos do controle. */
function useTextField<P extends TextProps & { id?: string; required?: boolean }>({
  label,
  error,
  help,
  autofocus,
  value,
  onChange,
  id,
  required,
  ...rest
}: P) {
  const uid = useId();
  const fieldId = id ?? `campo-${uid}`;
  return {
    frame: { label, error, help, required, htmlFor: fieldId },
    control: {
      ...rest,
      id: fieldId,
      value,
      onChange: (e: { target: { value: string } }) => onChange(e.target.value),
      required,
      'data-autofocus': autofocus || undefined,
      'aria-invalid': error ? true : undefined,
      'aria-describedby': fieldDescription(fieldId, error, help),
    },
  };
}

/** Campo de texto de uma linha. Os outros atributos (type, autoComplete, maxLength, placeholder...) vão para o <input>. */
export function UiInput(props: TextProps & Omit<ComponentPropsWithoutRef<'input'>, keyof TextProps>) {
  const { frame, control } = useTextField(props);
  const el = useAutofocus<HTMLInputElement>(props.autofocus);
  return (
    <UiField {...frame}>
      <input {...control} ref={el} className="ods-field w-full" />
    </UiField>
  );
}

/** Campo de texto longo. */
export function UiTextarea({
  className,
  ...props
}: TextProps & Omit<ComponentPropsWithoutRef<'textarea'>, keyof TextProps>) {
  const { frame, control } = useTextField(props);
  const el = useAutofocus<HTMLTextAreaElement>(props.autofocus);
  return (
    <UiField {...frame}>
      <textarea {...control} ref={el} className={cx('ods-field block w-full', className)} />
    </UiField>
  );
}

/** Caixa de seleção sem rótulo à vista, com a área de toque de 40 px em volta. */
export function UiCheckbox({
  checked,
  onChange,
  'aria-label': label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  'aria-label': string;
}) {
  return (
    <label className="ods-choice ods-hit">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
        className="ods-checkbox-input"
      />
    </label>
  );
}

/** Interruptor do Material 3, com o rótulo ao lado e a descrição embaixo. Salva a cada mudança. */
export function UiSwitch({
  label,
  description,
  disabled,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  disabled?: boolean;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const uid = useId();
  return (
    <label className="ods-choice items-center" data-disabled={disabled ? 'true' : undefined}>
      <button
        type="button"
        role="switch"
        aria-labelledby={`${uid}-label`}
        aria-checked={checked}
        aria-describedby={description ? `${uid}-desc` : undefined}
        disabled={disabled}
        className="ods-switch"
        onClick={() => onChange(!checked)}
      >
        <span className="ods-switch-handle" aria-hidden="true">
          <Check size={16} />
        </span>
      </button>
      <span>
        <span id={`${uid}-label`}>{label}</span>
        {description && (
          <span id={`${uid}-desc`} className="ods-choice-description">
            {description}
          </span>
        )}
      </span>
    </label>
  );
}

/** Botões segmentados: uma escolha entre poucas opções lado a lado. É um radiogroup: as setas trocam a escolha. */
export function UiSegmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  const move = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = options.length;
    const keys: Record<string, number> = {
      ArrowRight: i + 1,
      ArrowDown: i + 1,
      ArrowLeft: i - 1,
      ArrowUp: i - 1,
      Home: 0,
      End: n - 1,
    };
    const next = keys[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const j = (next + n) % n;
    onChange(options[j].value);
    (e.currentTarget.parentElement?.children[j] as HTMLElement | undefined)?.focus();
  };
  return (
    <div className="ods-segmented" role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          className="ods-hit"
          aria-checked={value === o.value}
          tabIndex={value === o.value || (!options.some((x) => x.value === value) && i === 0) ? 0 : -1}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => move(e, i)}
        >
          {value === o.value && <Check size={18} aria-hidden="true" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}
