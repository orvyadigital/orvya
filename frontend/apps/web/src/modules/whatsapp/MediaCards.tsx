import { cn } from '@orvya/ui/lib/utils';
import { Spinner } from '@orvya/ui/shadcn/spinner';
import { fileSize } from './format';
import { pageCount } from './pdfCover';

/** Extensão do arquivo, como o WhatsApp mostra ("PDF"). */
export const fileKind = (name: string | null | undefined) =>
  /\.([a-z0-9]{2,5})$/i.exec(name ?? '')?.[1].toUpperCase();

const FILE_COLOR: Record<string, string> = {
  PDF: 'text-destructive',
  DOC: 'text-blue-600',
  DOCX: 'text-blue-600',
  ODT: 'text-blue-600',
  XLS: 'text-green-600',
  XLSX: 'text-green-600',
  CSV: 'text-green-600',
};

/** Folha com a ponta dobrada, na cor do tipo e com a extensão embaixo. */
export function FileIcon({ kind }: { kind: string | undefined }) {
  return (
    <span aria-hidden className={cn('wa-file-icon', FILE_COLOR[kind ?? ''] ?? 'text-muted-foreground')}>
      <svg viewBox="0 0 26 31" width="26" height="31">
        <path d="M3 0h14l9 9v19a3 3 0 0 1-3 3H3a3 3 0 0 1-3-3V3a3 3 0 0 1 3-3z" fill="currentColor" />
        <path d="M17 0l9 9h-6a3 3 0 0 1-3-3z" className="wa-file-fold" />
      </svg>
      {kind && kind.length <= 4 && <span>{kind}</span>}
    </span>
  );
}

/**
 * Cartão de documento: no PDF, o alto da primeira página; embaixo, o ícone, o nome em até duas linhas, as páginas, o tipo e
 * o tamanho. Com `cover` e sem o endereço ainda, o lugar da página fica guardado.
 */
export function FileCard({
  name,
  size,
  cover,
  loading,
}: {
  name: string;
  size: number | null | undefined;
  cover?: { url: string | null; pages?: number };
  loading?: boolean;
}) {
  const kind = fileKind(name);
  return (
    <>
      {cover && <span className="wa-cover">{cover.url && <img src={cover.url} alt="" />}</span>}
      <span className="wa-file">
        <FileIcon kind={kind} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 [overflow-wrap:anywhere]">{name}</span>
          <span className="wa-file-details">
            {[cover?.pages && pageCount(cover.pages), kind, size != null && fileSize(size)]
              .filter(Boolean)
              .join(' • ')}
          </span>
        </span>
        {loading && <Spinner className="size-4 shrink-0 self-center" />}
      </span>
    </>
  );
}

/**
 * Medida da foto no balão, como no WhatsApp Web: a deitada ocupa a largura toda, com a altura dela; a em pé fica mais
 * estreita e é cortada no meio a partir de 338 px.
 */
export function photoBox(width: number, height: number): { width: number; height: number } {
  if (!width || !height) return { width: 330, height: 186 };
  if (height > width) return { width: 240, height: Math.min(338, Math.round((240 * height) / width)) };
  return { width: 330, height: Math.max(83, Math.round((330 * height) / width)) };
}
export const boxStyle = ({ width, height }: { width: number; height: number }) => ({
  width,
  aspectRatio: `${width} / ${height}`,
});
