import type { CSSProperties } from 'react';
import { Icon, type IconSize } from '@orvya/ui';

/**
 * Ícones de tipo de arquivo da própria Microsoft (os do OneDrive e do Office, do pacote Fluent), em
 * public/assets/icons/file-types, sem alteração (31/12/2026, pedido do dono). O PDF segue o desenho de antes, da SVG Repo
 * (svgrepo.com/show/255818). Os demais tipos ficam com o clipe.
 */
const FILE_IMAGE = new Map<string, string>(
  Object.entries({
    pdf: ['pdf'],
    docx: ['doc', 'docx', 'odt', 'rtf'],
    xlsx: ['xls', 'xlsx', 'xlsm', 'ods'],
    pptx: ['ppt', 'pptx', 'odp'],
    csv: ['csv'],
    txt: ['txt'],
    zip: ['zip', 'rar', '7z'],
    photo: ['png', 'jpg', 'jpeg', 'webp', 'gif'],
  }).flatMap(([file, extensions]) =>
    extensions.map((ext) => [ext, `/assets/icons/file-types/${file}.svg`] as const),
  ),
);

export function FileTypeIcon({ fileName, size = 'md' }: { fileName: string; size?: IconSize }) {
  const ext = /\.([^.]+)$/.exec(fileName)?.[1].toLowerCase() ?? '';
  const image = FILE_IMAGE.get(ext);
  // A mesma caixa dos ícones do catálogo (`app-icon`, no degrau `size`), com a imagem ocupando a caixa inteira.
  if (image)
    return (
      <span
        aria-hidden
        data-symbol={`file-${ext}`}
        className="app-icon"
        style={{ '--icon-size': `var(--icon-${size})` } as CSSProperties}
      >
        <img src={image} alt="" draggable={false} className="block size-full object-contain" />
      </span>
    );
  return <Icon name="paperclip" size={size} aria-hidden />;
}
