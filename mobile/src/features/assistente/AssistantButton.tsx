import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useKeyboardState } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useBottomSpace } from '@/components/BottomSpace';
import { FLOATING_HEIGHT, type FloatingState } from '@/components/FloatingSpace';
import { LIQUID_GLASS, LiquidGlass } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import { OrvyaIA } from '@/components/OrvyaIA';
import { PressScale } from '@/components/PressScale';
import { Text } from '@/components/Text';
import { colors, space } from '@/theme';
import { motion } from '@/theme/motion';
import { openAssistant } from './open';

const EMBLEM = 26;
const MIC = 40;
const MIC_ROOM = MIC + (FLOATING_HEIGHT - MIC) / 2;
/** Quanto o botão anda para sair pela direita: mais que a largura dele com a margem. */
const OUT = 240;

/**
 * O Orvya IA ao alcance do dedo em todas as telas, no canto de baixo, acima da barra de abas: o emblema, o nome e o microfone,
 * que abre a conversa já gravando, num vidro que deixa a tela aparecer atrás.
 * Assim que a tela rola, sobra só o emblema; de volta ao começo dela, ele abre de novo.
 */
export function AssistantButton({ compact, hidden: covered, lift }: FloatingState) {
  const bottom = useBottomSpace();
  const typing = useKeyboardState((keyboard) => keyboard.isVisible);
  const hidden = covered || typing;
  /** Largura do nome, medida na tela. */
  const [name, setName] = useState(0);
  const open = useSharedValue(compact ? 0 : 1);
  useEffect(() => {
    open.set(withSpring(compact ? 0 : 1, motion.slide));
  }, [compact, open]);
  const away = useSharedValue(hidden ? 1 : 0);
  useEffect(() => {
    away.set(withSpring(hidden ? 1 : 0, motion.slide));
  }, [hidden, away]);

  // O vidro do sistema se apaga quando o que está em volta dele fica transparente: ali, o botão sai pelo lado.
  const place = useAnimatedStyle(() =>
    LIQUID_GLASS
      ? { transform: [{ translateX: OUT * away.get() }] }
      : {
          opacity: 1 - Math.min(1, Math.max(0, away.get())),
          transform: [{ scale: 1 - 0.2 * away.get() }],
        },
  );
  const nameStyle = useAnimatedStyle(() => ({
    width: Math.max(0, name * open.get()),
    opacity: open.get(),
  }));
  const micStyle = useAnimatedStyle(() => ({
    width: Math.max(0, MIC_ROOM * open.get()),
    opacity: open.get(),
  }));
  return (
    <Animated.View
      pointerEvents={hidden ? 'none' : 'box-none'}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      style={[styles.host, { bottom: bottom + space.md + lift }, place]}
    >
      <LiquidGlass clear style={styles.pill}>
        <PressScale
          testID="orvya-ia-flutuante"
          accessibilityRole="button"
          accessibilityLabel="Abrir o Orvya IA"
          onPress={() => openAssistant()}
          style={styles.main}
        >
          <View style={styles.emblem}>
            <OrvyaIA width={EMBLEM} />
          </View>
          <Animated.View style={[styles.tail, nameStyle]}>
            {/* Fora da medida do que encolhe: o nome não quebra nem se refaz no caminho. */}
            <View style={styles.free}>
              <View
                onLayout={({ nativeEvent }) => setName(Math.ceil(nativeEvent.layout.width))}
                style={styles.name}
              >
                <Text maxFontSizeMultiplier={1.2}>Orvya IA</Text>
              </View>
            </View>
          </Animated.View>
        </PressScale>
        <Animated.View
          pointerEvents={compact ? 'none' : 'auto'}
          accessibilityElementsHidden={compact}
          importantForAccessibility={compact ? 'no-hide-descendants' : 'auto'}
          style={[styles.tail, micStyle]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Falar com o Orvya IA"
            hitSlop={(FLOATING_HEIGHT - MIC) / 2}
            onPress={() => openAssistant(undefined, { dictate: true })}
            style={({ pressed }) => [styles.mic, pressed && styles.pressed]}
          >
            <Icon name="microphone" size="text" color={colors.onIaInk} />
          </Pressable>
        </Animated.View>
      </LiquidGlass>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  host: { position: 'absolute', right: space.lg, transformOrigin: 'right bottom' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: FLOATING_HEIGHT,
    borderRadius: FLOATING_HEIGHT / 2,
  },
  main: { flexDirection: 'row', alignItems: 'center' },
  emblem: {
    width: FLOATING_HEIGHT - 2,
    height: FLOATING_HEIGHT - 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tail: { height: FLOATING_HEIGHT - 2, overflow: 'hidden' },
  free: {
    position: 'absolute',
    left: 0,
    width: 240,
    height: FLOATING_HEIGHT - 2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  name: { paddingRight: space.md },
  mic: {
    width: MIC,
    height: MIC,
    marginTop: (FLOATING_HEIGHT - 2 - MIC) / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: MIC / 2,
    backgroundColor: colors.iaInk,
  },
  pressed: { opacity: 0.8 },
});
