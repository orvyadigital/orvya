import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { ORVYA_IA } from '@orvya/ui/orvya-ia-paths';
import { colors, useShade } from '@/theme';

export type OrvyaIAForm = keyof typeof ORVYA_IA;
/** Parado, do envio até a resposta começar, uma vez quando ela começa e na entrada da tela. */
export type OrvyaIAMotion = 'still' | 'thinking' | 'answered' | 'opening';

/** Momento (de 0 a 1), largura e altura da peça. */
type Key = readonly [at: number, x: number, y: number];
interface Move {
  ms: number;
  loop?: true;
  curve: readonly [number, number, number, number];
  spark: readonly Key[];
  bar: readonly Key[];
}

const HIDDEN = [0.62, 0] as const;
/** Os mesmos movimentos do web (styles/orvya-ia.css): a faísca se fecha numa travessa, que completa a letra, e volta a abrir. */
const MOVES: Record<Exclude<OrvyaIAMotion, 'still'>, Move> = {
  thinking: {
    ms: 1800,
    loop: true,
    curve: [0.65, 0, 0.35, 1],
    spark: [
      [0, 1, 1],
      [0.14, 1, 1],
      [0.46, 1.1, 0.2],
      [0.56, 1.1, 0.2],
      [0.86, 1, 1],
      [1, 1, 1],
    ],
    bar: [
      [0, ...HIDDEN],
      [0.14, ...HIDDEN],
      [0.46, 1, 1],
      [0.56, 1, 1],
      [0.86, ...HIDDEN],
      [1, ...HIDDEN],
    ],
  },
  answered: {
    ms: 800,
    curve: [0.3, 0, 0.2, 1],
    spark: [
      [0, 1.1, 0.2],
      [0.55, 1.24, 1.24],
      [1, 1, 1],
    ],
    bar: [
      [0, 1, 1],
      [0.45, ...HIDDEN],
      [1, ...HIDDEN],
    ],
  },
  opening: {
    ms: 1400,
    curve: [0.5, 0, 0.2, 1],
    spark: [
      [0, 1.1, 0.2],
      [0.25, 1.1, 0.2],
      [0.68, 1.2, 1.2],
      [1, 1, 1],
    ],
    bar: [
      [0, 1, 1],
      [0.25, 1, 1],
      [0.62, ...HIDDEN],
      [1, ...HIDDEN],
    ],
  },
};
/** Instante de cada ciclo de "thinking" em que a travessa está fechada: só dali ela se abre na faísca. */
const CLOSED_AT = MOVES.thinking.ms / 2;

const CURVES = {
  thinking: Easing.bezierFn(...MOVES.thinking.curve),
  answered: Easing.bezierFn(...MOVES.answered.curve),
  opening: Easing.bezierFn(...MOVES.opening.curve),
};

function sizeAt(keys: readonly Key[], at: number, curve: (part: number) => number) {
  'worklet';
  let next = 1;
  while (next < keys.length - 1 && at > keys[next][0]) next += 1;
  const [from, x, y] = keys[next - 1];
  const [to, nextX, nextY] = keys[next];
  const part = curve(Math.min(1, Math.max(0, (at - from) / (to - from))));
  return [{ scaleX: x + (nextX - x) * part }, { scaleY: y + (nextY - y) * part }];
}

/**
 * Logo do Orvya IA (docs/identidade-visual/orvya-ia.md). A forma segue a largura: `horizontal` a partir de 96, `sigla` de
 * 32 a 95 e `letra` de 16 a 31. Fica parado para quem reduz o movimento no aparelho. Sem `label`, fica fora da leitura do
 * VoiceOver: é o caso de quando o nome já está escrito ao lado.
 */
export function OrvyaIA({
  form = 'letra',
  motion = 'still',
  width,
  label,
}: {
  form?: OrvyaIAForm;
  motion?: OrvyaIAMotion;
  width: number;
  label?: string;
}) {
  const shade = useShade();
  const quiet = useReducedMotion();
  const wanted = quiet ? 'still' : motion;
  const [playing, setPlaying] = useState(wanted);
  const started = useRef(0);
  const time = useSharedValue(0);

  useEffect(() => {
    if (wanted === playing) return;
    const cycle = MOVES.thinking.ms;
    const past = (Date.now() - started.current) % cycle;
    // Do pensar para a resposta, espera a travessa fechar.
    const wait = playing === 'thinking' && wanted === 'answered' ? (CLOSED_AT - past + cycle) % cycle : 0;
    const timer = setTimeout(() => setPlaying(wanted), wait);
    return () => clearTimeout(timer);
  }, [wanted, playing]);

  const move = playing === 'still' ? null : MOVES[playing];
  const curve = playing === 'still' ? null : CURVES[playing];
  useEffect(() => {
    if (!move) return;
    started.current = Date.now();
    time.set(0);
    const run = withTiming(1, {
      duration: move.ms,
      easing: Easing.linear,
      reduceMotion: ReduceMotion.System,
    });
    time.set(move.loop ? withRepeat(run, -1) : run);
  }, [move, time]);

  const spark = useAnimatedStyle(() => ({
    transform: move && curve ? sizeAt(move.spark, time.get(), curve) : [{ scaleX: 1 }, { scaleY: 1 }],
  }));
  const bar = useAnimatedStyle(() => ({
    transform: move && curve ? sizeAt(move.bar, time.get(), curve) : [{ scaleX: 1 }, { scaleY: 0 }],
  }));

  const { largura, altura, caixa, travessa, desenhoFaisca, letras } = ORVYA_IA[form];
  const unit = width / largura;
  const place = (box: { x: number; y: number; width: number; height: number }) => ({
    left: box.x * unit,
    top: box.y * unit,
    width: box.width * unit,
    height: box.height * unit,
  });
  return (
    <View
      style={{ width, height: altura * unit }}
      pointerEvents="none"
      {...(label
        ? { accessible: true, accessibilityRole: 'image', accessibilityLabel: label }
        : { 'aria-hidden': true })}
    >
      <Animated.View style={[styles.part, place(travessa), { backgroundColor: colors.iaSpark }, bar]} />
      <Animated.View style={[styles.part, place(caixa), spark]}>
        <Svg
          width={caixa.width * unit}
          height={caixa.height * unit}
          viewBox={`${caixa.x} ${caixa.y} ${caixa.width} ${caixa.height}`}
        >
          <Path d={desenhoFaisca} fill={shade(colors.iaSpark)} />
        </Svg>
      </Animated.View>
      <Svg width={width} height={altura * unit} viewBox={`0 0 ${largura} ${altura}`}>
        <Path d={letras} fill={shade(colors.iaInk)} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  part: { position: 'absolute' },
});
