import { useEffect, useRef, useState } from 'react';
import { Button } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';

export interface ImageChange {
  file: File | null;
  /** Pede a remoção da imagem atual. */
  remove: boolean;
}
export const NO_IMAGE_CHANGE: ImageChange = { file: null, remove: false };

/** Envio de logotipo (PNG ou SVG) ou de favicon (também ICO), com a prévia. */
export function LogoUpload({
  id,
  label,
  current,
  value,
  onChange,
  favicon,
  disabled,
}: {
  id: string;
  label: string;
  current: string | null;
  value: ImageChange;
  onChange: (value: ImageChange) => void;
  favicon?: boolean;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => {
    if (!value.file) {
      setLocal(null);
      return;
    }
    const url = URL.createObjectURL(value.file);
    setLocal(url);
    return () => URL.revokeObjectURL(url);
  }, [value.file]);
  const preview = value.remove ? null : (local ?? current);
  const name = label.toLowerCase();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span
        className={cn(
          'grid h-12 shrink-0 place-items-center overflow-hidden rounded-md border border-dashed border-border bg-muted/50 px-2.5 text-muted-foreground',
          favicon ? 'w-12' : 'min-w-28',
        )}
      >
        {preview ? (
          <img
            src={preview}
            alt={`Prévia: ${name}`}
            className={favicon ? 'size-6 object-contain' : 'h-7 w-auto max-w-40 object-contain'}
          />
        ) : (
          <span className="text-xs">{favicon ? '—' : 'Sem imagem'}</span>
        )}
      </span>
      {!disabled && (
        <>
          <input
            ref={input}
            type="file"
            className="hidden"
            tabIndex={-1}
            aria-hidden
            accept={
              favicon
                ? '.png,.svg,.ico,image/png,image/svg+xml,image/x-icon,image/vnd.microsoft.icon'
                : '.png,.svg,image/png,image/svg+xml'
            }
            onChange={(event) => {
              const file = event.target.files?.[0];
              // Limpo na hora, para o mesmo arquivo poder ser escolhido de novo.
              event.target.value = '';
              if (file) onChange({ file, remove: false });
            }}
          />
          <Button
            id={id}
            size="sm"
            variant="outline"
            aria-label={`${preview ? 'Trocar' : 'Enviar'} ${name}`}
            onClick={() => input.current?.click()}
          >
            {preview ? 'Trocar' : 'Enviar imagem'}
          </Button>
          {preview && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Remover ${name}`}
              onClick={() => onChange({ file: null, remove: !!current })}
            >
              Remover
            </Button>
          )}
        </>
      )}
    </div>
  );
}
