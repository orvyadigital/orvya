import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '@/components/Icon';
import type { MenuAction } from '@/components/Menu';
import { RowLine } from '@/components/Surface';
import { Text } from '@/components/Text';
import { colors, floatingShadow, size, space } from '@/theme';
import { motion } from '@/theme/motion';
import { REACTION_BAR_HEIGHT, ReactionBar } from './Reactions';

/** Onde o balão está na janela. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const ROW = size.touch;
const MENU_WIDTH = 250;
const GAP = space.sm;

/**
 * Mensagem em destaque no iPhone, como no WhatsApp: a conversa escurece, o balão fica à frente com a barra de reações em cima e
 * as opções embaixo. Perto das bordas, tudo anda até caber na tela.
 */
export function MessageFocus({
  rect,
  mine,
  reaction,
  actions,
  onReact,
  onMore,
  onClose,
  children,
}: {
  rect: Rect;
  mine: boolean;
  reaction: string | undefined;
  actions: MenuAction[];
  /** Ausente quando não dá para reagir a esta mensagem. */
  onReact?: (emoji: string) => void;
  onMore: () => void;
  onClose: () => void;
  /** O mesmo balão, sem responder ao toque. */
  children: ReactNode;
}) {
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const above = onReact ? REACTION_BAR_HEIGHT + GAP : 0;
  const menu = actions.length * ROW;
  const top = insets.top + space.sm + above;
  const bottom = height - insets.bottom - space.lg - menu - GAP;
  // Uma mensagem maior que a tela aparece cortada: o que importa são as opções dela.
  const shown = Math.min(rect.height, Math.max(80, bottom - top));
  const target = Math.max(top, Math.min(rect.y, bottom - shown));
  const move = useSharedValue(rect.y - target);
  useEffect(() => {
    move.set(withSpring(0, motion.surface));
  }, [move]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: move.get() }] }));
  const side = mine ? { right: width - rect.x - rect.width } : { left: rect.x };
  const [visible, setVisible] = useState(true);
  const chosen = useRef<(() => void) | null>(null);
  const closed = useRef(false);
  /** A escolha só vale depois que o destaque saiu da tela: o iPhone não abre uma folha por cima de uma que está fechando. */
  const finish = () => {
    if (closed.current) return;
    closed.current = true;
    onClose();
    chosen.current?.();
  };
  const leave = (action: (() => void) | null = null) => {
    if (chosen.current || !visible) return;
    chosen.current = action;
    setVisible(false);
    // O sistema avisa ao terminar; se não avisar, a escolha não se perde.
    setTimeout(finish, Platform.OS === 'ios' ? 350 : 0);
  };
  const run = (action: () => void) => () => leave(action);
  return (
    <Modal
      transparent
      visible={visible}
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => leave()}
      onDismiss={finish}
    >
      <Animated.View
        entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)}
        exiting={FadeOut.duration(120)}
        style={[StyleSheet.absoluteFill, styles.dim]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Fechar"
        onPress={() => leave()}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View
        accessibilityViewIsModal
        pointerEvents="box-none"
        style={[StyleSheet.absoluteFill, style]}
      >
        {onReact && (
          <Animated.View
            entering={ZoomIn.springify().dampingRatio(0.75).duration(320).reduceMotion(ReduceMotion.System)}
            style={[styles.at, { top: target - above }, mine ? { right: space.md } : { left: space.md }]}
          >
            <ReactionBar
              current={reaction}
              onPick={(emoji) => run(() => onReact(emoji))()}
              onMore={run(onMore)}
            />
          </Animated.View>
        )}
        <View
          pointerEvents="none"
          style={[
            styles.at,
            side,
            { top: target, width: rect.width, height: shown },
            shown < rect.height && styles.cut,
          ]}
        >
          {children}
        </View>
        <Animated.View
          entering={ZoomIn.springify().dampingRatio(0.8).duration(320).reduceMotion(ReduceMotion.System)}
          style={[
            styles.at,
            styles.menu,
            { top: target + shown + GAP },
            mine ? { right: space.md } : { left: space.md },
          ]}
        >
          {actions.map((action, index) => (
            <Pressable
              key={action.label}
              accessibilityRole="menuitem"
              accessibilityLabel={action.label}
              onPress={run(action.onPress)}
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}
            >
              <Text variant="input" tone={action.destructive ? 'danger' : 'default'} style={styles.label}>
                {action.label}
              </Text>
              {action.icon && (
                <Icon name={action.icon} color={action.destructive ? colors.alert : colors.action} />
              )}
              {index < actions.length - 1 && <RowLine inset={0} />}
            </Pressable>
          ))}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: colors.dim },
  at: { position: 'absolute' },
  cut: { overflow: 'hidden', borderRadius: 17 },
  menu: {
    ...floatingShadow,
    width: MENU_WIDTH,
    overflow: 'hidden',
    borderRadius: 16,
    borderCurve: 'continuous',
    backgroundColor: colors.raised,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: ROW,
    gap: space.md,
    paddingHorizontal: space.lg,
  },
  label: { flex: 1 },
  pressed: { backgroundColor: colors.pressed },
});
