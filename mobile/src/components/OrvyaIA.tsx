import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { ORVYA_IA, arcosDoOrvyaIA, type OrvyaIAForma } from '@orvya/ui/orvya-ia-paths';
import { colors, useShade } from '@/theme';

/** Parado, do envio até a resposta começar e uma vez quando ela começa. */
export type OrvyaIAMotion = 'still' | 'thinking' | 'answered';

/** Momento (de 0 a 1) e valor: quanto o arco se afasta do meio, na grade de 100, ou quanto do azul aparece. */
type Key = readonly [at: number, value: number];
interface Move {
  ms: number;
  loop?: true;
  curve: (part: number) => number;
  away: readonly Key[];
  blue: readonly Key[];
}

const linear = (part: number) => {
  'worklet';
  return part;
};
/** Os mesmos movimentos do web (styles/orvya-ia.css): o azul dá a volta nos arcos, e a faísca acende, fecha e abre. */
const MOVES: Record<Exclude<OrvyaIAMotion, 'still'>, Move> = {
  thinking: {
    ms: 2000,
    loop: true,
    curve: linear,
    away: [
      [0, 0],
      [1, 0],
    ],
    blue: [
      [0, 1],
      [0.1, 1],
      [0.27, 0],
      [0.83, 0],
      [1, 1],
    ],
  },
  answered: {
    ms: 900,
    curve: Easing.bezierFn(0.4, 0, 0.2, 1),
    away: [
      [0, 0],
      [0.3, -7.17],
      [0.64, 4.4],
      [1, 0],
    ],
    blue: [
      [0, 1],
      [0.56, 1],
      [1, 0],
    ],
  },
};

/** Para que lado cada arco se afasta do meio, em sentido horário a partir do azul, no alto à direita. */
const SIDES = [
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
] as const;
/** Folga em volta do símbolo, na grade de 100: as pontas dos arcos passam um pouco dela. */
const SLACK = 2;
const BOX = 100 + 2 * SLACK;

function valueAt(keys: readonly Key[], at: number, curve: (part: number) => number) {
  'worklet';
  let next = 1;
  while (next < keys.length - 1 && at > keys[next][0]) next += 1;
  const [from, value] = keys[next - 1];
  const [to, nextValue] = keys[next];
  return value + (nextValue - value) * curve(Math.min(1, Math.max(0, (at - from) / (to - from))));
}

/**
 * Logo do Orvya IA (docs/identidade-visual/orvya-ia.md). A forma segue a largura: `horizontal` a partir de 144, `vertical` a
 * partir de 96 e `simbolo` a partir de 16, com o traço reforçado abaixo de 24. Fica parado para quem reduz o movimento no
 * aparelho. Sem `label`, fica fora da leitura do VoiceOver: é o caso de quando o nome já está escrito ao lado.
 */
export function OrvyaIA({
  form = 'simbolo',
  motion = 'still',
  width,
  label,
}: {
  form?: OrvyaIAForma;
  motion?: OrvyaIAMotion;
  width: number;
  label?: string;
}) {
  const shade = useShade();
  const playing = useReducedMotion() ? 'still' : motion;
  const time = useSharedValue(0);
  const move = playing === 'still' ? null : MOVES[playing];

  useEffect(() => {
    if (!move) return;
    time.set(0);
    const run = withTiming(1, {
      duration: move.ms,
      easing: Easing.linear,
      reduceMotion: ReduceMotion.System,
    });
    time.set(move.loop ? withRepeat(run, -1) : run);
  }, [move, time]);

  const { largura, altura, simbolo, nome } = ORVYA_IA[form];
  const unit = width / largura;
  const height = altura * unit;
  const arcs = arcosDoOrvyaIA(form, width);
  const ink = shade(colors.iaInk);
  const blue = shade(colors.iaSpark);
  const grid = simbolo.escala * unit;
  const place = {
    left: simbolo.x * unit - SLACK * grid,
    top: simbolo.y * unit - SLACK * grid,
    width: BOX * grid,
    height: BOX * grid,
  };
  const drawing = (paths: ReactNode) => (
    <Svg width={place.width} height={place.height} viewBox={`${-SLACK} ${-SLACK} ${BOX} ${BOX}`}>
      {paths}
    </Svg>
  );
  return (
    <View
      style={{ width, height }}
      pointerEvents="none"
      {...(label
        ? { accessible: true, accessibilityRole: 'image', accessibilityLabel: label }
        : { 'aria-hidden': true })}
    >
      <View style={[styles.part, place]}>
        {move
          ? arcs.map((d, index) => (
              <Arc
                key={d}
                index={index}
                move={move}
                time={time}
                grid={grid}
                blue={drawing(<Path d={d} fill={blue} />)}
              >
                {drawing(<Path d={d} fill={ink} />)}
              </Arc>
            ))
          : drawing(arcs.map((d, index) => <Path key={d} d={d} fill={index ? ink : blue} />))}
      </View>
      {nome && (
        <Svg width={width} height={height} viewBox={`${-nome.x} ${-nome.y} ${largura} ${altura}`}>
          <Path d={nome.d} fill={ink} />
        </Svg>
      )}
    </View>
  );
}

/** Um arco em movimento: o desenho em Tinta e, por cima, o mesmo em azul, que aparece e some. */
function Arc({
  index,
  move,
  time,
  grid,
  blue,
  children,
}: {
  index: number;
  move: Move;
  time: SharedValue<number>;
  /** Quantos pontos vale uma unidade da grade de 100. */
  grid: number;
  blue: ReactNode;
  children: ReactNode;
}) {
  const [x, y] = SIDES[index];
  const { away, blue: light, curve, loop } = move;
  const shift = useAnimatedStyle(() => {
    const distance = valueAt(away, time.get(), curve) * grid;
    return { transform: [{ translateX: x * distance }, { translateY: y * distance }] };
  });
  const glow = useAnimatedStyle(() => {
    // Pensando, cada arco está um quarto de volta atrás do anterior; na resposta, o primeiro continua azul.
    if (!loop) return { opacity: index ? valueAt(light, time.get(), curve) : 1 };
    return { opacity: valueAt(light, (time.get() + (4 - index) / 4) % 1, curve) };
  });
  return (
    <Animated.View style={[styles.part, shift]}>
      {children}
      <Animated.View style={[styles.part, glow]}>{blue}</Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  part: { position: 'absolute' },
});
