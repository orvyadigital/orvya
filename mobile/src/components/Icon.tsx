import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ICON_PATHS } from '@orvya/ui/icon-paths';
import { colors, iconSize, iconStroke, useShade, type Color, type IconRole } from '@/theme';

/** Desenhos que só existem no app, na grade de 24: os de traço, com o traço do catálogo do web, e a marca do Orvya IA. */
const APP_ICONS = {
  /** Dois traços, o de baixo mais curto: o sinal de menu lateral dos apps de iPhone. */
  menu: { d: 'M4 8.5h16M4 15.5h10', stroke: true },
  /** A seta do botão de voltar; assets/imagens/voltar.png é este mesmo desenho, para a barra do iPhone. */
  back: { d: 'M14.75 5.25 8 12l6.75 6.75', stroke: true },
  /** A letra da marca Orvya IA na grade de 24: a faísca é o segundo traçado, na cor dela. */
  assistant: {
    d: 'M10.13 2.87H13.87L22.56 21.13H19.48L12 5.41L4.52 21.13H1.44L10.13 2.87Z',
    spark:
      'M11.67 12.24C11.67 12.06 11.82 11.91 12 11.91C12.18 11.91 12.33 12.06 12.33 12.24Q12.81 15.58 16.14 16.05C16.33 16.05 16.47 16.2 16.47 16.38C16.47 16.56 16.33 16.71 16.14 16.71Q12.81 17.19 12.33 20.52C12.33 20.71 12.18 20.86 12 20.86C11.82 20.86 11.67 20.71 11.67 20.52Q11.19 17.19 7.86 16.71C7.67 16.71 7.53 16.56 7.53 16.38C7.53 16.2 7.67 16.05 7.86 16.05Q11.19 15.58 11.67 12.24Z',
  },
  /** Segue para uma pergunta pronta. */
  ask: { d: 'M7 17 17 7M8.5 7H17v8.5', stroke: true },
} satisfies Record<string, Drawing>;

export type IconName = keyof typeof ICON_PATHS | keyof typeof APP_ICONS;

interface Drawing {
  d: string;
  /** Só nas marcas preenchidas, que têm a própria caixa. */
  viewBox?: string;
  stroke?: true;
  /** Só na marca do Orvya IA: a parte azul. */
  spark?: string;
}

/** O desenho de um ícone, para quem o entrega ao sistema em vez de pôr na tela. */
export const drawingOf = (name: IconName): Drawing =>
  name in APP_ICONS ? APP_ICONS[name as keyof typeof APP_ICONS] : ICON_PATHS[name as keyof typeof ICON_PATHS];

const GRID = 24;
/** Uma marca preenche a própria caixa; na grade, os outros desenhos deixam uma folga em volta. */
const BRAND = 20 / GRID;

interface GlyphProps {
  name: IconName;
  color?: Color;
  style?: StyleProp<ViewStyle>;
  /** Só quando o ícone é a única informação; ao lado de um texto, fica fora da leitura. */
  label?: string;
}

/** Desenho num tamanho qualquer, para o que não é ícone da tela (a foto de uma pessoa, uma ilustração). */
export function Glyph({
  name,
  size,
  stroke = iconStroke.text,
  color = colors.action,
  style,
  label,
}: GlyphProps & {
  size: number;
  /** Espessura do traço em pontos, a mesma em qualquer tamanho de desenho. */
  stroke?: number;
}) {
  const shade = useShade();
  const icon = drawingOf(name);
  // A marca do Orvya IA tem as próprias cores; sobre um fundo cheio, fica numa cor só, a do texto ao lado.
  const own = !!icon.spark && color !== colors.inverse;
  const paint = shade(own ? colors.iaInk : color);
  const filled = !icon.stroke;
  const brand = filled && name in ICON_PATHS;
  const side = brand ? size * BRAND : size;
  return (
    <View
      style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}
      accessible={!!label}
      accessibilityRole={label ? 'image' : undefined}
      accessibilityLabel={label}
      pointerEvents="none"
    >
      {/* Os desenhos do Lucide vêm recortados em 22 da grade de 24: a grade inteira não corta a ponta do traço. */}
      <Svg width={side} height={side} viewBox={brand ? icon.viewBox : `0 0 ${GRID} ${GRID}`}>
        <Path
          d={icon.d}
          fill={filled ? paint : 'none'}
          stroke={filled ? undefined : paint}
          strokeWidth={filled ? undefined : (stroke * GRID) / size}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {!!icon.spark && <Path d={icon.spark} fill={own ? shade(colors.iaSpark) : paint} />}
      </Svg>
    </View>
  );
}

export interface IconProps extends GlyphProps {
  /** Papel do ícone, que dá o tamanho: `button`, sozinho num botão; `text`, ao lado de um texto; `small`, num metadado. */
  size?: IconRole;
}

/** Ícone da tela: tamanho pelo papel e traço igual em todos. O preto é o dos botões; o que só informa usa `muted`. */
export function Icon({ size = 'text', ...props }: IconProps) {
  return <Glyph {...props} size={iconSize[size]} stroke={iconStroke[size]} />;
}
