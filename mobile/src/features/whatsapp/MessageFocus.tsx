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
import { LIQUID_GLASS, LiquidGlass } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import type { MenuAction } from '@/components/Menu';
import { RowLine } from '@/components/Surface';
import { Text } from '@/components/Text';
import { alpha, colors, size, space } from '@/theme';
import { motion } from '@/theme/motion';
import { useHandler } from '@/lib/useHandler';
import { CORNER } from './MessageBubble';
import { REACTION_BAR_HEIGHT, ReactionBar } from './Reactions';

/** Onde o balão está na janela. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const ROW = size.touch;
const GAP = space.sm;
/** Respiro do menu de vidro, em que a opção tocada tem os próprios cantos. */
const PAD = LIQUID_GLASS ? 6 : 0;

/**
 * Mensagem em destaque no iPhone, como no WhatsApp: a conversa escurece só um pouco e continua visível, e o balão fica à frente
 * com a barra de reações em cima e as opções embaixo, as duas de vidro. Perto das bordas, tudo anda até caber na tela. O menu
 * imita o do sistema: do iOS 26 em diante, com o ícone antes do nome e sem divisórias.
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
  const menu = actions.length ? actions.length * ROW + PAD * 2 : 0;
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
  const leave = useHandler((action: (() => void) | null = null) => {
    if (chosen.current || !visible) return;
    chosen.current = action;
    setVisible(false);
    // O sistema avisa ao terminar; se não avisar, a escolha não se perde.
    setTimeout(finish, Platform.OS === 'ios' ? 350 : 0);
  });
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
        {actions.length > 0 && (
          <Animated.View
            entering={ZoomIn.springify().dampingRatio(0.8).duration(320).reduceMotion(ReduceMotion.System)}
            style={[
              styles.at,
              { top: target + shown + GAP },
              mine ? { right: space.md } : { left: space.md },
            ]}
          >
            <LiquidGlass still style={styles.menu}>
              {actions.map((action, index) => {
                const icon = action.icon && (
                  <Icon name={action.icon} color={action.destructive ? colors.alert : colors.action} />
                );
                return (
                  <Pressable
                    key={action.label}
                    accessibilityRole="menuitem"
                    accessibilityLabel={action.label}
                    onPress={run(action.onPress)}
                    style={({ pressed }) => [styles.action, pressed && styles.pressed]}
                  >
                    {LIQUID_GLASS && icon}
                    <Text
                      variant="input"
                      tone={action.destructive ? 'danger' : 'default'}
                      style={styles.label}
                    >
                      {action.label}
                    </Text>
                    {!LIQUID_GLASS && icon}
                    {!LIQUID_GLASS && index < actions.length - 1 && <RowLine inset={0} />}
                  </Pressable>
                );
              })}
            </LiquidGlass>
          </Animated.View>
        )}
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  dim: { backgroundColor: LIQUID_GLASS ? alpha(colors.dim, 0.45) : colors.dim },
  at: { position: 'absolute' },
  cut: { overflow: 'hidden', borderRadius: CORNER },
  menu: {
    minWidth: 250,
    maxWidth: 320,
    padding: PAD,
    overflow: LIQUID_GLASS ? 'visible' : 'hidden',
    borderRadius: LIQUID_GLASS ? ROW / 2 + PAD : 16,
    borderCurve: 'continuous',
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: ROW,
    gap: space.md,
    paddingHorizontal: LIQUID_GLASS ? space.md : space.lg,
    borderRadius: LIQUID_GLASS ? ROW / 2 : 0,
  },
  label: { flexGrow: 1, flexShrink: 1 },
  pressed: { backgroundColor: colors.pressed },
});
