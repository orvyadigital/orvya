import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { DRAWER_EDGE } from '@/lib/device';
import { haptics } from '@/lib/haptics';
import { useHandler } from '@/lib/useHandler';
import { colors, space, type Color } from '@/theme';
import { gloss } from './Glass';
import { Icon, type IconName } from './Icon';
import { Menu, type MenuContent } from './Menu';
import { Text } from './Text';

export interface SwipeAction {
  label: string;
  icon: IconName;
  /** Preenchimento da pílula; o ícone fica em branco, e o nome, embaixo. */
  color: Color;
  onPress: () => void;
}

/** No lugar de uma ação, um menu que sai da própria pílula: o "Mais", com o que não coube na linha. */
export interface SwipeMenu extends Omit<SwipeAction, 'onPress'> {
  menu: MenuContent;
}

export type SwipeItem = SwipeAction | SwipeMenu;

/** Largura de cada botão com a linha aberta. */
const ACTION = 76;
/** Quanto o dedo anda para o lado até a linha sair do lugar. Antes disso, quem anda é a lista. */
const START = 12;
/** Andou isto para cima ou para baixo primeiro: é rolagem, e a linha não se mexe até o próximo toque. */
const SCROLL = 8;
/** Quanto da velocidade do dedo conta ao soltar: um puxão curto e rápido abre a linha. */
const TOSS = 0.1;
/** Parte da linha a partir da qual soltar já faz a ação da ponta. */
const FULL = 0.55;
/** Sem repique: a linha encosta no lugar e para, como as do iPhone. */
const SETTLE = { duration: 340, dampingRatio: 1, reduceMotion: ReduceMotion.System } as const;

/** Fecha a linha aberta. Só uma fica com as ações à mostra: abrir outra, ou rolar a lista, fecha a anterior. */
let opened: { id: string; close: () => void } | null = null;
export const closeSwipeRow = () => opened?.close();

/** Para onde a linha vai com o dedo em `to`: de um lado sem ações ela não sai, e depois dos botões ela pesa. */
function follow(to: number, limit: number, free: boolean): number {
  'worklet';
  const far = Math.abs(to);
  if (!limit) return 0;
  if (free || far <= limit) return to;
  return Math.sign(to) * (limit + (far - limit) * 0.15);
}

/**
 * Linha com ações ao arrastar: `leading` aparece ao puxar para a direita e `trailing`, para a esquerda. A linha acompanha o dedo
 * ponto a ponto; soltar depois da metade dos botões a deixa aberta. Com `full`, levar a linha até longe já faz a ação da ponta,
 * como nas conversas do WhatsApp; com `direct`, basta passar do botão. O VoiceOver não arrasta linhas e não lê estes botões: as
 * mesmas ações precisam estar no toque longo e em `accessibilityActions` da linha.
 */
export function SwipeRow({
  leading = [],
  trailing = [],
  direct,
  full = false,
  enabled = true,
  children,
}: {
  leading?: SwipeItem[];
  trailing?: SwipeItem[];
  /** De que lado soltar já é a ação: só no `leading` ou nos dois. */
  direct?: 'leading' | 'both';
  /** Levar a linha até longe faz a ação da ponta: a primeira do `leading` e a última do `trailing`. */
  full?: boolean;
  enabled?: boolean;
  children: ReactNode;
}) {
  const x = useSharedValue(0);
  const width = useSharedValue(0);
  /** Onde a linha estava quando o dedo a pegou, e quanto ele já tinha andado: ela sai do lugar sem salto. */
  const from = useSharedValue(0);
  const skipped = useSharedValue(0);
  /** Soltar agora faz a ação da ponta. */
  const armed = useSharedValue(false);
  /** De 0 a 1, o quanto o botão da ponta tomou o lugar dos outros. */
  const taken = useSharedValue(0);
  /** Os botões só são montados no primeiro arrasto: uma lista longa não carrega os de todas as linhas. */
  const [drawn, setDrawn] = useState(false);
  const [open, setOpen] = useState(false);

  const id = useId();
  const close = useCallback(() => {
    if (opened?.id === id) opened = null;
    setOpen(false);
    x.set(withSpring(0, SETTLE));
  }, [id, x]);
  useEffect(
    () => () => {
      if (opened?.id === id) opened = null;
    },
    [id],
  );

  const begin = useCallback(() => {
    if (opened?.id !== id) opened?.close();
    setDrawn(true);
  }, [id]);
  const settle = useCallback(
    (to: number) => {
      setOpen(to !== 0);
      if (to) opened = { id, close };
      else if (opened?.id === id) opened = null;
    },
    [close, id],
  );
  // As ações mudam a cada desenho da lista: o gesto procura as mais novas só ao soltar, e não é refeito no meio do arrasto.
  const act = useHandler((toTheRight: boolean) => {
    settle(0);
    const action = toTheRight ? leading[0] : trailing.at(-1);
    if (action && 'onPress' in action) action.onPress();
  });

  const room = { leading: leading.length * ACTION, trailing: trailing.length * ACTION };
  /** O que está na ponta é uma ação, e não um menu: dá para fazê-la só de soltar. */
  const can = {
    leading: !!leading[0] && 'onPress' in leading[0],
    trailing: trailing.length > 0 && 'onPress' in trailing[trailing.length - 1],
  };
  const atOnce = { leading: !!direct && can.leading, trailing: direct === 'both' && can.trailing };
  const far = { leading: full && can.leading, trailing: full && can.trailing };

  const pan = Gesture.Pan()
    .withTestId('arrastar-linha')
    .enabled(enabled && room.leading + room.trailing > 0)
    .activeOffsetX([-START, START])
    .failOffsetY([-SCROLL, SCROLL])
    // A borda da tela fica para o gesto de voltar e para o menu lateral.
    .hitSlop({ left: -DRAWER_EDGE })
    .onStart(({ translationX }) => {
      from.set(x.get());
      skipped.set(translationX);
      armed.set(false);
      taken.set(0);
      scheduleOnRN(begin);
    })
    .onUpdate(({ translationX }) => {
      const start = from.get();
      let to = start + translationX - skipped.get();
      // Fechar uma linha aberta não abre o outro lado no mesmo arrasto.
      if (start > 1) to = Math.max(0, to);
      else if (start < -1) to = Math.min(0, to);
      const side = to > 0 ? 'leading' : 'trailing';
      x.set(follow(to, room[side], far[side]));
      const reach = Math.abs(to);
      const ready = far[side]
        ? reach > Math.max(room[side] + ACTION / 2, width.get() * FULL)
        : atOnce[side] && reach > room[side] * 0.75;
      if (ready === armed.get()) return;
      armed.set(ready);
      taken.set(withSpring(ready && far[side] ? 1 : 0, SETTLE));
      if (ready) scheduleOnRN(haptics.selection);
    })
    // Também quando o sistema tira o toque da tela: a linha nunca fica parada no meio do caminho.
    .onEnd(({ velocityX }, success) => {
      const now = x.get();
      const start = from.get();
      const velocity = success ? velocityX : 0;
      if (success && armed.get()) {
        x.set(withSpring(0, SETTLE));
        scheduleOnRN(act, now > 0);
        return;
      }
      const at = now + velocity * TOSS;
      let to = 0;
      if (start >= -1 && room.leading && !atOnce.leading && at > room.leading / 2) to = room.leading;
      if (start <= 1 && room.trailing && !atOnce.trailing && at < -room.trailing / 2) to = -room.trailing;
      x.set(withSpring(to, { ...SETTLE, velocity }));
      scheduleOnRN(settle, to);
    });

  const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return (
    <GestureDetector gesture={pan}>
      <View
        style={styles.row}
        onLayout={({ nativeEvent }) => {
          width.set(nativeEvent.layout.width);
        }}
      >
        {drawn && leading.length > 0 && (
          <Panel side="leading" items={leading} x={x} taken={taken} open={open} close={close} />
        )}
        {drawn && trailing.length > 0 && (
          <Panel side="trailing" items={trailing} x={x} taken={taken} open={open} close={close} />
        )}
        <Animated.View style={moved}>
          {children}
          {open && (
            // Com a linha aberta, tocar nela só a fecha: nem o registro nem o menu de segurar abrem.
            <Pressable
              testID="fechar-linha"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              onPress={close}
              style={StyleSheet.absoluteFill}
            />
          )}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

/** Os botões de um lado, por baixo da linha. */
function Panel({
  side,
  items,
  x,
  taken,
  open,
  close,
}: {
  side: 'leading' | 'trailing';
  items: SwipeItem[];
  x: SharedValue<number>;
  taken: SharedValue<number>;
  open: boolean;
  close: () => void;
}) {
  const sign = side === 'leading' ? 1 : -1;
  const shown = useAnimatedStyle(() => {
    const width = Math.max(0, x.get() * sign);
    // Com a linha fechada, um fio da cor das pílulas apareceria na divisória.
    return { width, opacity: width > 0 ? 1 : 0 };
  });
  const edge = side === 'leading' ? 0 : items.length - 1;
  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents={open ? 'auto' : 'none'}
      style={[styles.panel, side === 'leading' ? styles.leading : styles.trailing, shown]}
    >
      {items.map((item, index) => (
        <Slot
          key={item.label}
          item={item}
          share={1 / items.length}
          edge={index === edge}
          sign={sign}
          x={x}
          taken={taken}
          close={close}
        />
      ))}
    </Animated.View>
  );
}

/** Um botão: cresce junto com a linha, e o da ponta toma o lugar dos outros quando soltar já é a ação dele. */
function Slot({
  item,
  share,
  edge,
  sign,
  x,
  taken,
  close,
}: {
  item: SwipeItem;
  /** Parte dele na largura à mostra. */
  share: number;
  edge: boolean;
  sign: 1 | -1;
  x: SharedValue<number>;
  taken: SharedValue<number>;
  close: () => void;
}) {
  const slot = useAnimatedStyle(() => {
    const width = Math.max(0, x.get() * sign);
    return {
      width: width * interpolate(taken.get(), [0, 1], [share, edge ? 1 : 0]),
      opacity: edge ? 1 : 1 - taken.get(),
    };
  });
  // O desenho e o nome só aparecem quando já cabem.
  const face = useAnimatedStyle(() => ({
    opacity: interpolate(x.get() * sign * share, [ACTION * 0.45, ACTION * 0.85], [0, 1], 'clamp'),
  }));
  const { label, icon, color } = item;
  const closing = (action: () => void) => () => {
    close();
    action();
  };
  const drawing = (
    <>
      <View style={[styles.pill, gloss(color)]}>
        <Animated.View style={face}>
          <Icon name={icon} color={colors.inverse} />
        </Animated.View>
      </View>
      <Animated.View style={[styles.label, face]}>
        <Text variant="tiny" align="center" numberOfLines={2} maxFontSizeMultiplier={1.1}>
          {label}
        </Text>
      </Animated.View>
    </>
  );
  return (
    <Animated.View style={[styles.slot, slot]}>
      {'menu' in item ? (
        <Menu
          menu={{
            ...item.menu,
            actions: item.menu.actions.map((option) => ({ ...option, onPress: closing(option.onPress) })),
          }}
          style={styles.action}
        >
          {drawing}
        </Menu>
      ) : (
        <Pressable
          onPress={closing(item.onPress)}
          style={({ pressed }) => [styles.action, pressed && styles.pressed]}
        >
          {drawing}
        </Pressable>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { overflow: 'hidden' },
  panel: { position: 'absolute', top: 0, bottom: 0, flexDirection: 'row', overflow: 'hidden' },
  leading: { left: 0 },
  trailing: { right: 0 },
  slot: { height: '100%', overflow: 'hidden' },
  action: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xs },
  pill: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'center',
    height: 36,
    marginHorizontal: space.sm,
    borderRadius: 18,
    overflow: 'hidden',
  },
  label: { width: ACTION - space.xs },
  pressed: { opacity: 0.6 },
});
