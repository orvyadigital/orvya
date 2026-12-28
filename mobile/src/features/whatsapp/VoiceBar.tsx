import { duration } from '@orvya/shared/whatsapp';
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeOut,
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { IconButton } from '@/components/Button';
import { Icon } from '@/components/Icon';
import { useBackdrop } from '@/components/Surface';
import { Text } from '@/components/Text';
import { colors, floatingShadow, space } from '@/theme';
import { motion } from '@/theme/motion';
import { AudioStrip } from './AudioStrip';
import { MAX_SECONDS, type Voice } from './useVoice';

/** Quanto o dedo anda para o lado até desistir da gravação e para cima até travá-la. */
const CANCEL = 110;
const LOCK = 64;
/** Mais rápido que isto é um toque, que já começa com a gravação travada. */
const HOLD_MS = 180;
const SHOWN_BARS = 36;

export const MIC = 48;

/** Quanto o dedo já andou a partir do microfone. */
export function useVoiceDrag() {
  return { x: useSharedValue(0), y: useSharedValue(0) };
}
type Drag = { x: SharedValue<number>; y: SharedValue<number> };

/**
 * O microfone da caixa, como no WhatsApp: segurar grava e soltar envia; para o lado cancela e para cima trava. Um toque, que
 * também é o que o leitor de tela faz, começa já travada.
 */
export function MicButton({ voice, drag, disabled }: { voice: Voice; drag: Drag; disabled?: boolean }) {
  /** O gesto já foi decidido (cancelado ou travado): soltar o dedo não faz mais nada. */
  const settled = useRef(true);
  const { x, y } = drag;
  const back = () => {
    x.set(withSpring(0, motion.touch));
    y.set(withSpring(0, motion.touch));
  };
  const hold = Gesture.Pan()
    .runOnJS(true)
    .enabled(!disabled)
    .activateAfterLongPress(HOLD_MS)
    .shouldCancelWhenOutside(false)
    .onStart(() => {
      settled.current = false;
      void voice.start('held');
    })
    .onUpdate(({ translationX, translationY }) => {
      if (settled.current) return;
      // Um eixo por vez: quem vai para o lado não trava sem querer.
      const sideways = -translationX > -translationY;
      x.set(sideways ? Math.min(0, translationX) : 0);
      y.set(sideways ? 0 : Math.min(0, translationY));
      if (sideways && translationX < -CANCEL) {
        settled.current = true;
        voice.discard();
        back();
      } else if (!sideways && translationY < -LOCK) {
        settled.current = true;
        voice.lock();
        back();
      }
    })
    .onFinalize((_event, released) => {
      if (settled.current) return;
      settled.current = true;
      back();
      // Uma ligação ou um painel do sistema tirou o toque da tela: a pessoa não soltou para enviar, e decide depois.
      if (released) void voice.send();
      else if (voice.phase === 'asking') voice.discard();
      else void voice.review();
    });
  const tap = Gesture.Tap()
    .runOnJS(true)
    .enabled(!disabled)
    .maxDuration(HOLD_MS)
    .onEnd((_event, success) => {
      if (success) void voice.start('locked');
    });
  const held = voice.phase === 'held';
  const grown = useSharedValue(0);
  useEffect(() => {
    grown.set(withSpring(held ? 1 : 0, motion.touch));
  }, [held, grown]);
  const swell = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() * 0.4 }, { scale: 1 + grown.get() * 0.5 }],
  }));
  return (
    <GestureDetector gesture={Gesture.Race(hold, tap)}>
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel="Gravar mensagem de voz"
        accessibilityHint="Toque para gravar com as mãos livres, ou segure e solte para enviar"
        accessibilityState={{ disabled: !!disabled }}
        accessibilityActions={[{ name: 'activate' }]}
        onAccessibilityAction={() => void voice.start('locked')}
        style={styles.mic}
      >
        {held && <LockHint y={y} />}
        <Animated.View style={[styles.micFace, swell]}>
          <Icon name="microphone" size="button" color={colors.inverse} />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

/** Cadeado acima do microfone: mostra até onde subir para gravar com as mãos livres. */
function LockHint({ y }: { y: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() * 0.3 }] }));
  return (
    <Animated.View
      entering={FadeIn.duration(180).reduceMotion(ReduceMotion.System)}
      exiting={FadeOut.duration(120)}
      pointerEvents="none"
      style={[styles.lock, style]}
    >
      <Icon name="lock" size="text" color={colors.muted} />
      <Icon name="angle-up" size="small" color={colors.muted} />
    </Animated.View>
  );
}

/** Ponto vermelho que pulsa enquanto grava. */
function Pulse() {
  const light = useSharedValue(1);
  useEffect(() => {
    light.set(
      withRepeat(
        withSequence(withTiming(0.25, { duration: 550 }), withTiming(1, { duration: 550 })),
        -1,
        false,
        undefined,
        ReduceMotion.System,
      ),
    );
  }, [light]);
  const style = useAnimatedStyle(() => ({ opacity: light.get() }));
  return <Animated.View style={[styles.pulse, style]} />;
}

/** O que ocupa o lugar do campo durante a gravação. */
export function VoiceBar({ voice, drag }: { voice: Voice; drag: Drag }) {
  const { phase, seconds, levels, note } = voice;
  const backdrop = useBackdrop();
  const { x } = drag;
  const slide = useAnimatedStyle(() => ({
    opacity: interpolate(-x.get(), [0, CANCEL], [1, 0.15]),
    transform: [{ translateX: x.get() * 0.5 }],
  }));
  if (phase === 'idle') return null;
  const time = (
    <View
      accessible
      accessibilityLabel={`Gravando, ${duration(seconds)} de ${duration(MAX_SECONDS)}`}
      style={styles.time}
    >
      <Pulse />
      <Text variant="input" maxFontSizeMultiplier={1.2} style={styles.digits}>
        {duration(seconds)}
      </Text>
    </View>
  );
  return (
    <View style={[styles.bar, { backgroundColor: backdrop }]}>
      {phase === 'asking' ? (
        <Text tone="muted" style={styles.inset}>
          Aguardando o microfone…
        </Text>
      ) : phase === 'held' ? (
        <>
          {time}
          <Animated.View style={[styles.cancel, slide]}>
            <Icon name="angle-left" size="small" color={colors.muted} />
            <Text tone="muted" numberOfLines={1}>
              Deslize para cancelar
            </Text>
          </Animated.View>
        </>
      ) : (
        <>
          <IconButton icon="trash-alt" variant="plain" label="Descartar gravação" onPress={voice.discard} />
          {phase === 'review' && note ? (
            <View style={styles.fill}>
              <AudioStrip
                id="gravacao"
                sound={note.sound}
                load={() => Promise.resolve(note.sound)}
                seconds={note.sound.seconds ?? undefined}
                label="Gravação"
              />
            </View>
          ) : (
            <>
              {time}
              <View style={styles.waves}>
                {levels.slice(-SHOWN_BARS).map((level, index) => (
                  <View key={index} style={[styles.wave, { height: Math.max(3, level * 26) }]} />
                ))}
              </View>
              <IconButton
                icon="stop-circle"
                variant="plain"
                label="Parar e ouvir antes de enviar"
                onPress={() => void voice.review()}
              />
            </>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  mic: { width: MIC, height: MIC, alignItems: 'center', justifyContent: 'center' },
  micFace: {
    width: MIC,
    height: MIC,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: MIC / 2,
    backgroundColor: colors.primary,
  },
  lock: {
    ...floatingShadow,
    position: 'absolute',
    bottom: MIC + space.xxl,
    width: 40,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    borderRadius: 20,
    backgroundColor: colors.raised,
  },
  bar: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  inset: { paddingLeft: space.md },
  time: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.md },
  digits: { fontVariant: ['tabular-nums'] },
  pulse: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.alert },
  cancel: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs },
  waves: {
    flex: 1,
    height: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 2,
    overflow: 'hidden',
  },
  wave: { width: 3, borderRadius: 1.5, backgroundColor: colors.muted },
});
