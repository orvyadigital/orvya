import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, ScrollView, StyleSheet, View } from 'react-native';
import { KeyboardEvents, useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Glyph, type IconName } from '@/components/Icon';
import type { MenuAction } from '@/components/Menu';
import { PressScale } from '@/components/PressScale';
import { Text } from '@/components/Text';
import { useKeyboardGap } from '@/features/assistente/useKeyboardGap';
import { useBackClose } from '@/lib/useBackClose';
import { colors, column, radius, space, type Color } from '@/theme';

/** Uma opção do "+". */
export interface AttachAction extends Omit<MenuAction, 'icon'> {
  /** Desenhado pelo app, e não pelo menu do sistema: pode ser qualquer ícone. */
  icon?: IconName;
  /** O nome embaixo do ícone, quando o do menu é comprido demais para o lugar. */
  short?: string;
  /** Cor do ícone, uma por opção, como no WhatsApp. */
  tint?: Color;
}

const ROUND = 60;
/** Altura do teclado enquanto o app não viu nenhum, e a menor em que duas linhas de opções aparecem. */
const USUAL = 320;
const LEAST = 240;
/** Quanto o painel e o teclado levam para trocar de lugar. */
const SWAP_MS = 250;

/** A última altura do teclado: o painel ocupa o mesmo lugar, e a caixa não sai de onde está. */
let keyboard = USUAL;
KeyboardEvents.addListener('keyboardDidShow', ({ height }) => {
  if (height > 0) keyboard = height;
});

export interface AttachPanelState {
  open: boolean;
  /** As opções à mostra; `null` com o painel fora da tela. */
  actions: AttachAction[] | null;
  /** Altura do painel aberto. */
  height: number;
  /** Quanto ele sobe a caixa agora. Com o teclado ainda na tela, só o que falta para os dois juntos. */
  lift: SharedValue<number>;
  show: (actions: AttachAction[]) => void;
  /** O teclado volta para o lugar do painel. */
  swap: () => void;
  close: () => void;
}

/** O painel do "+", no lugar do teclado. */
export function useAttachPanel(): AttachPanelState {
  const gap = useKeyboardGap();
  const { progress } = useReanimatedKeyboardAnimation();
  const [open, setOpen] = useState(false);
  const [actions, setActions] = useState<AttachAction[] | null>(null);
  const [height, setHeight] = useState(USUAL);
  const up = useSharedValue(0);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(leaving.current), []);
  const lift = useDerivedValue(() => up.get() * height * (1 - progress.get()));

  const slide = (to: 0 | 1) =>
    up.set(withTiming(to, { duration: SWAP_MS, reduceMotion: ReduceMotion.System }));
  const leave = (then?: () => void) => {
    if (!open) return;
    setOpen(false);
    clearTimeout(leaving.current);
    leaving.current = setTimeout(() => {
      then?.();
      setActions(null);
    }, SWAP_MS + 50);
  };
  const close = () => {
    if (open) slide(0);
    leave();
  };
  useBackClose(open, close);
  return {
    open,
    actions,
    height,
    lift,
    show: (next) => {
      clearTimeout(leaving.current);
      setHeight(Math.max(LEAST, keyboard - gap));
      setActions(next);
      setOpen(true);
      // Com o teclado aberto, ele desce e o painel já está atrás dele.
      if (Keyboard.isVisible()) up.set(1);
      else slide(1);
      Keyboard.dismiss();
    },
    // O teclado sobe por cima; o painel só sai depois.
    swap: () => leave(() => up.set(0)),
    close,
  };
}

/** A caixa com o painel embaixo, fora da tela enquanto está fechado. */
export function PanelHost({
  panel,
  margin,
  children,
}: {
  panel: AttachPanelState;
  /** A margem do fim da tela, que com o painel aberto fica dentro dele. */
  margin: number;
  children: ReactNode;
}) {
  const { actions, height, lift } = panel;
  const raised = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.get() }] }));
  return (
    <Animated.View pointerEvents="box-none" style={[actions && { marginBottom: -height }, raised]}>
      {children}
      {actions && (
        <View
          testID="painel-anexos"
          style={[styles.panel, { marginTop: space.xs - margin, height: height + margin - space.xs }]}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[styles.grid, { paddingBottom: margin + space.md }]}
          >
            {actions
              .filter(({ hidden }) => !hidden)
              .map((action) => (
                <Option key={action.label} action={action} onChoose={panel.close} />
              ))}
          </ScrollView>
        </View>
      )}
    </Animated.View>
  );
}

function Option({
  action: { label, short, tint = colors.link, icon, disabled, onPress },
  onChoose,
}: {
  action: AttachAction;
  onChoose: () => void;
}) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={() => {
        onChoose();
        onPress();
      }}
      style={[styles.option, disabled && styles.off]}
    >
      <View style={styles.round}>{icon && <Glyph name={icon} size={30} color={tint} />}</View>
      <Text variant="small" align="center" numberOfLines={2} maxFontSizeMultiplier={1.3}>
        {short ?? label}
      </Text>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  panel: {
    overflow: 'hidden',
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderCurve: 'continuous',
    backgroundColor: colors.neutral,
  },
  grid: {
    ...column,
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: space.lg,
    paddingHorizontal: space.sm,
    paddingTop: space.xxl,
  },
  option: { width: '25%', minHeight: 92, alignItems: 'center', gap: space.md, paddingHorizontal: space.xs },
  round: {
    width: ROUND,
    height: ROUND,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: ROUND / 2,
    backgroundColor: colors.raised,
  },
  off: { opacity: 0.5 },
});
