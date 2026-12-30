import { View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { ICON_PATHS } from '@orvya/ui/icon-paths';
import { colors, iconSize, iconStroke, useShade, type Color, type IconRole } from '@/theme';

/**
 * Desenhos que só existem no app, na grade de 24: os de traço, com o traço do catálogo do web, as marcas do Orvya IA e do
 * WhatsApp e os sinais de entrega das conversas.
 */
const APP_ICONS = {
  /** Dois traços, o de baixo mais curto: o sinal de menu lateral dos apps de iPhone. */
  menu: { d: 'M4 8.5h16M4 15.5h10', stroke: true },
  /** A seta do botão de voltar; assets/imagens/voltar.png é este mesmo desenho, para a barra do iPhone. */
  back: { d: 'M14.75 5.25 8 12l6.75 6.75', stroke: true },
  /** O símbolo do Orvya IA na grade de 24, no traço reforçado dos tamanhos pequenos; `spark` é o arco azul. */
  assistant: {
    d: 'M12.71 20.31C13.78 16.64 16.64 13.78 20.31 12.71C21.01 12.52 21.73 12.92 21.94 13.62C22.14 14.32 21.74 15.05 21.05 15.26C18.25 16.07 16.07 18.25 15.26 21.05C15.05 21.74 14.32 22.14 13.62 21.94C12.92 21.73 12.52 21.01 12.71 20.31ZM3.69 12.71C7.36 13.78 10.22 16.64 11.29 20.31C11.48 21.01 11.08 21.73 10.38 21.94C9.68 22.14 8.95 21.74 8.74 21.05C7.93 18.25 5.75 16.07 2.95 15.26C2.26 15.05 1.86 14.32 2.06 13.62C2.27 12.92 2.99 12.52 3.69 12.71ZM11.29 3.69C10.22 7.36 7.36 10.22 3.69 11.29C2.99 11.48 2.27 11.08 2.06 10.38C1.86 9.68 2.26 8.95 2.95 8.74C5.75 7.93 7.93 5.75 8.74 2.95C8.95 2.26 9.68 1.86 10.38 2.06C11.08 2.27 11.48 2.99 11.29 3.69Z',
    spark:
      'M20.31 11.29C16.64 10.22 13.78 7.36 12.71 3.69C12.52 2.99 12.92 2.27 13.62 2.06C14.32 1.86 15.05 2.26 15.26 2.95C16.07 5.75 18.25 7.93 21.05 8.74C21.74 8.95 22.14 9.68 21.94 10.38C21.73 11.08 21.01 11.48 20.31 11.29Z',
  },
  /**
   * O WhatsApp na barra de abas: o balão no traço dos outros ícones, na mesma altura deles, e o telefone cheio da marca, que em
   * traço se fecharia num borrão.
   */
  chats: {
    d: 'M3 21l1.65-3.8a9 9 0 1 1 3.4 2.9z',
    stroke: true,
    solid:
      'M14.647 13.278q.17 0 1.271.574t1.167.691q.026.065.026.196q0 .43-.222.991q-.209.509-.926.854t-1.33.346q-.743 0-2.478-.808q-1.278-.587-2.217-1.539t-1.93-2.412q-.939-1.395-.926-2.53v-.104q.039-1.187.965-2.06q.313-.287.678-.287q.078 0 .235.02t.248.02q.248 0 .346.085t.202.359q.104.261.43 1.148t.326.978q0 .274-.45.75t-.45.606q0 .091.065.196q.443.952 1.33 1.786q.73.691 1.969 1.317q.156.091.287.091q.196 0 .704-.632t.678-.632z',
  },
  /** O adesivo de canto dobrado, que abre os emojis de dentro do campo de mensagem. */
  sticker: {
    d: 'M21 14.8V5.5A2.5 2.5 0 0 0 18.5 3h-13A2.5 2.5 0 0 0 3 5.5v13A2.5 2.5 0 0 0 5.5 21h9.3a2.5 2.5 0 0 0 1.77-.73l3.7-3.7A2.5 2.5 0 0 0 21 14.8zM15 21v-3.5a2.5 2.5 0 0 1 2.5-2.5H21',
    stroke: true,
  },
  /**
   * A situação de uma mensagem do WhatsApp, nos desenhos do app web (modules/whatsapp/icons.ts): os sinais são do Orvya, na
   * proporção dos do WhatsApp, e o relógio e os avisos, do Material (Apache 2.0).
   */
  sending: {
    d: 'M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z',
  },
  sent: {
    d: 'M5.08 14A1 1 0 0 1 6.52 12.6L10.32 16.5A1 1 0 0 1 8.88 17.9ZM10.38 17.83A1 1 0 0 1 8.82 16.57L17.32 6.07A1 1 0 0 1 18.88 7.33Z',
  },
  delivered: {
    d: 'M2.33 14A1 1 0 0 1 3.77 12.6L7.57 16.5A1 1 0 0 1 6.13 17.9ZM7.63 17.83A1 1 0 0 1 6.07 16.57L14.57 6.07A1 1 0 0 1 16.13 7.33ZM10.49 16.51A1 1 0 0 1 11.91 15.09L13.31 16.49A1 1 0 0 1 11.89 17.91ZM13.38 17.83A1 1 0 0 1 11.82 16.57L20.32 6.07A1 1 0 0 1 21.88 7.33Z',
  },
  unsent: {
    d: 'M11 15h2v2h-2zm0-8h2v6h-2zm.99-5C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8z',
  },
  unsure: {
    d: 'M11 18h2v-2h-2v2zm1-16C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm0-14c-2.21 0-4 1.79-4 4h2c0-1.1.9-2 2-2s2 .9 2 2c0 2-3 1.75-3 5h2c0-2.25 3-2.5 3-5 0-2.21-1.79-4-4-4z',
  },
  /** Envia uma mensagem do WhatsApp: o avião cheio, de lado, com a dobra que entra pela cauda. */
  send: {
    d: 'M4.6 4.2 20.2 11.1A1 1 0 0 1 20.2 12.9L4.6 19.8A1 1 0 0 1 3.23 18.6L4.9 13.1 12.5 12 4.9 10.9 3.23 5.4A1 1 0 0 1 4.6 4.2Z',
  },
  /** Segue para uma pergunta pronta. */
  ask: { d: 'M7 17 17 7M8.5 7H17v8.5', stroke: true },
  /** Responder e encaminhar uma mensagem, a mesma seta para cada lado. */
  reply: { d: 'M20 18v-2a4 4 0 0 0-4-4H4M9 17l-5-5 5-5', stroke: true },
  forward: { d: 'M4 18v-2a4 4 0 0 1 4-4h12M15 17l5-5-5-5', stroke: true },
  /** O tipo da última mensagem na lista de conversas, cheios como os do WhatsApp (Material, Apache 2.0). */
  'kind-image': {
    d: 'M12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4zM9 2 7.17 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3.17L15 2zm3 15a5 5 0 1 1 0-10 5 5 0 0 1 0 10z',
  },
  'kind-video': {
    d: 'M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11z',
  },
  'kind-voice': {
    d: 'M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72z',
  },
  'kind-document': {
    d: 'M6 2a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zm7 7V3.5L18.5 9z',
  },
  'kind-location': {
    d: 'M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z',
  },
  'kind-contact': {
    d: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z',
  },
  /** Volta do painel de anexos e do quadro de emojis para o teclado. */
  keyboard: {
    d: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M6.5 9h.01M10.2 9h.01M13.8 9h.01M17.5 9h.01M6.5 12h.01M10.2 12h.01M13.8 12h.01M17.5 12h.01M8 15.5h8',
    stroke: true,
  },
} satisfies Record<string, Drawing>;

export type IconName = keyof typeof ICON_PATHS | keyof typeof APP_ICONS;

interface Drawing {
  d: string;
  /** Só nas marcas preenchidas, que têm a própria caixa. */
  viewBox?: string;
  stroke?: true;
  /** Só na marca do Orvya IA: a parte azul. */
  spark?: string;
  /** Num desenho de traço, a parte cheia. */
  solid?: string;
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
        {!!icon.solid && <Path d={icon.solid} fill={paint} />}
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
