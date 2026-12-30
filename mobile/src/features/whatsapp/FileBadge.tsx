import Svg, { Path, Text as Letters } from 'react-native-svg';
import { fileKindOf } from '@/components/FileTypeIcon';
import { alpha, colors, useShade, type Color } from '@/theme';

/** A cor da folha, por tipo de arquivo; os outros ficam no cinza. */
const PAPER: Partial<Record<ReturnType<typeof fileKindOf>, Color>> = {
  pdf: colors.danger,
  word: colors.primary,
  'file-excel': colors.success,
  'file-csv': colors.success,
  'file-image': colors.warning,
};
/** O que escrever quando o nome veio sem extensão. */
const LETTERS: Partial<Record<ReturnType<typeof fileKindOf>, string>> = {
  pdf: 'PDF',
  word: 'DOC',
  'file-excel': 'XLS',
  'file-csv': 'CSV',
  'file-image': 'IMG',
  'file-zipper': 'ZIP',
};

/** Extensão do nome, até quatro letras. */
export const extensionOf = (name: string | null | undefined) =>
  /\.([a-z0-9]{2,4})$/i.exec(name ?? '')?.[1] ?? null;

/** A folha do documento no balão, como no WhatsApp: cheia, na cor do tipo, com o canto dobrado e a extensão escrita. */
export function FileBadge({
  name,
  mime,
  height = 28,
}: {
  name: string;
  mime?: string | null;
  height?: number;
}) {
  const shade = useShade();
  const kind = fileKindOf(name, mime);
  const letters = (extensionOf(name) ?? LETTERS[kind] ?? '').toUpperCase();
  return (
    <Svg width={(height * 22) / 28} height={height} viewBox="0 0 22 28" pointerEvents="none">
      <Path
        d="M3 0H14L22 8V25A3 3 0 0 1 19 28H3A3 3 0 0 1 0 25V3A3 3 0 0 1 3 0Z"
        fill={shade(PAPER[kind] ?? colors.gray)}
      />
      <Path d="M14 0 22 8H16.5A2.5 2.5 0 0 1 14 5.5Z" fill={shade(alpha(colors.inverse, 0.45))} />
      {!!letters && (
        <Letters
          x={11}
          y={21}
          fontSize={letters.length > 3 ? 6.6 : 8}
          fontWeight="700"
          textAnchor="middle"
          fill={shade(colors.inverse)}
        >
          {letters}
        </Letters>
      )}
    </Svg>
  );
}
