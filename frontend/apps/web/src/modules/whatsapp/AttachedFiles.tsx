import { Icon, IconButton, type IconName } from '@orvya/ui';
import { fileSize } from './format';
import { Glyph } from './Inserters';

/** Um anexo à espera do envio: do computador (`file`), do cadastro do Orvya ou o de uma resposta rápida. */
export interface AttachedFile {
  id: string;
  name: string;
  size: number | null;
  type?: string | null;
  file?: File;
}

const ICONS: Record<string, IconName> = {
  pdf: 'file-pdf',
  doc: 'file-word',
  docx: 'file-word',
  odt: 'file-word',
  xls: 'file-excel',
  xlsx: 'file-excel',
  csv: 'file-csv',
};

function TypeIcon({ type, extension }: { type: string; extension: string }) {
  if (type.startsWith('audio/')) return <Glyph name="sound" />;
  const name = type.startsWith('image/')
    ? 'camera'
    : type.startsWith('video/')
      ? 'video'
      : (ICONS[extension] ?? 'file-alt');
  return <Icon name={name} aria-hidden />;
}

/** Anexos prontos para o envio, acima da caixa, um por linha: o ícone do tipo, o nome sem a extensão, o tamanho e a extensão. */
export function AttachedFiles({
  items,
  onRemove,
}: {
  items: AttachedFile[];
  onRemove: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <ul aria-label="Arquivos anexados" className="wa-files">
      {items.map(({ id, name, size, type }) => {
        // Extensão tem letra: o "2026" de "Contrato 10.2026" é do nome.
        const extension = /\.(?=[a-z0-9]*[a-z])[a-z0-9]{2,5}$/i.exec(name)?.[0].slice(1) ?? '';
        const title = (extension && name.slice(0, -extension.length - 1)) || name;
        return (
          <li key={id}>
            <span className="wa-files-icon">
              <TypeIcon type={type ?? ''} extension={extension.toLowerCase()} />
            </span>
            <span className="min-w-0 flex-1">
              <span title={name} className="block truncate text-sm leading-[18px] font-semibold">
                {title}
              </span>
              <span className="block truncate text-[13px] leading-[18px] text-muted-foreground">
                {[size != null && fileSize(size), extension.toUpperCase()].filter(Boolean).join(' · ')}
              </span>
            </span>
            <IconButton
              label={`Tirar ${name}`}
              variant="ghost"
              size="icon-xs"
              className="no-fill wa-mini-button"
              onClick={() => onRemove(id)}
            >
              <Icon name="times" />
            </IconButton>
          </li>
        );
      })}
    </ul>
  );
}
