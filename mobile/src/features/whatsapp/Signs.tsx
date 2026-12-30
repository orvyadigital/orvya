import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { drawingOf, Glyph, type IconName } from '@/components/Icon';
import { useShade, type Color } from '@/theme';
import { STATUS } from './status';

/** O maior aumento de letra que os sinais acompanham: o mesmo do texto ao lado. */
const MAX_FONT_SCALE = 1.4;
export const useTextScale = () => Math.min(useWindowDimensions().fontScale, MAX_FONT_SCALE);

/** Cada sinal recortado no próprio desenho, para ficar rente às letras. */
const BOXES: Partial<Record<IconName, [x: number, y: number, width: number, height: number]>> = {
  sent: [4.7, 5.6, 14.5, 12.5],
  delivered: [2, 5.6, 20.2, 12.5],
  sending: [2, 2, 20, 20],
  unsent: [2, 2, 20, 20],
  unsure: [2, 2, 20, 20],
};

/**
 * A situação de uma mensagem do escritório, na altura das letras ao lado. Num texto, o desenho se apoia na linha dele, como uma
 * letra. O nome da situação é dito por quem o usa.
 */
export function StatusSign({
  status,
  height,
  color,
}: {
  status: keyof typeof STATUS;
  /** Altura do visto, em pontos; os sinais redondos têm um pouco mais. */
  height: number;
  /** Sobre uma foto, a do texto ao lado. */
  color?: Color;
}) {
  const shade = useShade();
  const scale = useTextScale();
  const { icon, color: own } = STATUS[status];
  const [x, y, width, tall] = BOXES[icon]!;
  const round = width === tall;
  const side = (round ? height * 1.15 : height) * scale;
  const box = { width: (side * width) / tall, height: side };
  return (
    <View testID={`situacao-${status}`} pointerEvents="none" style={box}>
      <Svg {...box} viewBox={`${x} ${y} ${width} ${tall}`}>
        <Path d={drawingOf(icon).d} fill={shade(color ?? own)} />
      </Svg>
    </View>
  );
}

/** Ícone do tipo da mensagem dentro de um texto, do tamanho das letras. */
export function InlineIcon({ name, size, color }: { name: IconName; size: number; color: Color }) {
  const side = size * useTextScale();
  return (
    <View style={[styles.inline, { width: side, height: side * 0.86 }]}>
      <Glyph name={name} size={side} stroke={1.7} color={color} style={styles.lower} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Desce até a linha do texto, em vez de ficar inteiro acima dela.
  inline: { justifyContent: 'flex-end' },
  lower: { marginBottom: -2 },
});
