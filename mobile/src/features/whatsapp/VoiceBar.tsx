import { duration } from '@orvya/shared/whatsapp';
import { useEffect, useRef } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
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
import { LiquidGlass } from '@/components/Glass';
import { Icon } from '@/components/Icon';
import { PressScale } from '@/components/PressScale';
import { useBackdrop } from '@/components/Surface';
import { Text } from '@/components/Text';
import { colors, radius, size, space } from '@/theme';
import { motion } from '@/theme/motion';
import { useHandler } from '@/lib/useHandler';
import { AudioStrip } from './AudioStrip';
import { MAX_SECONDS, type Voice, type VoiceNote, type VoicePhase } from './useVoice';

const ANDROID = Platform.OS === 'android';
/** Quanto o dedo anda para o lado até desistir da gravação e para cima até travá-la. */
const CANCEL = 110;
const LOCK = 64;
/** Mais rápido que isto é um toque, que já começa com a gravação travada. */
const HOLD_MS = 180;
/** Quantas ondas cabem ao lado do tempo: no Android, dentro da caixa; no iPhone, na largura toda do painel. */
const SHOWN_BARS = ANDROID ? 36 : 64;

/** Altura da caixa e dos botões redondos ao lado dela, a de cada WhatsApp. */
export const MIC = ANDROID ? 48 : size.touch;

/** Sem o dedo no microfone: gravando com as mãos livres ou ouvindo antes de enviar. */
export const isHandsFree = (phase: VoicePhase) => phase === 'locked' || phase === 'review';

/** Quanto o dedo já andou a partir do microfone. */
export function useVoiceDrag() {
  return { x: useSharedValue(0), y: useSharedValue(0) };
}
type Drag = { x: SharedValue<number>; y: SharedValue<number> };

/** O desenho pesa para a cauda: um ponto e meio à direita o deixa no meio do círculo. */
export const SendIcon = () => (
  <Icon name="send" size="button" color={colors.inverse} style={{ transform: [{ translateX: 1.5 }] }} />
);

/** O avião cheio no fim da caixa, como no WhatsApp do iPhone: envia o texto, os arquivos ou a gravação. */
export function SendButton({
  label = 'Enviar',
  disabled,
  busy,
  onPress,
}: {
  label?: string;
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  return (
    <PressScale
      to={0.9}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.face, disabled && styles.off]}
    >
      <SendIcon />
    </PressScale>
  );
}

/**
 * O microfone da caixa, como no WhatsApp: segurar grava e soltar envia; para o lado cancela e para cima trava. Um toque, que
 * também é o que o leitor de tela faz, começa já travada. No iPhone, ele é um botão de vidro como os outros, também enquanto
 * grava: quem fica vermelho é o microfone ao lado do tempo.
 */
export function MicButton({ voice, drag, disabled }: { voice: Voice; drag: Drag; disabled?: boolean }) {
  /** O gesto já foi decidido (cancelado ou travado): soltar o dedo não faz mais nada. */
  const settled = useRef(true);
  const { x, y } = drag;
  const back = () => {
    x.set(withSpring(0, motion.touch));
    y.set(withSpring(0, motion.touch));
  };
  const press = useHandler(() => {
    settled.current = false;
    void voice.start('held');
  });
  const drift = useHandler((across: number, down: number) => {
    if (settled.current) return;
    // Um eixo por vez: quem vai para o lado não trava sem querer.
    const sideways = -across > -down;
    x.set(sideways ? Math.min(0, across) : 0);
    y.set(sideways ? 0 : Math.min(0, down));
    if (sideways && across < -CANCEL) {
      settled.current = true;
      voice.discard();
      back();
    } else if (!sideways && down < -LOCK) {
      settled.current = true;
      voice.lock();
      back();
    }
  });
  const letGo = useHandler((released: boolean) => {
    if (settled.current) return;
    settled.current = true;
    back();
    // Uma ligação ou um painel do sistema tirou o toque da tela: a pessoa não soltou para enviar, e decide depois.
    if (released) void voice.send();
    else if (voice.phase === 'asking') voice.discard();
    else void voice.review();
  });
  const hold = Gesture.Pan()
    .runOnJS(true)
    .enabled(!disabled)
    .activateAfterLongPress(HOLD_MS)
    .shouldCancelWhenOutside(false)
    .onStart(() => press())
    .onUpdate(({ translationX, translationY }) => drift(translationX, translationY))
    .onFinalize((_event, released) => letGo(released));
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
    transform: [{ translateX: x.get() * 0.4 }, { scale: 1 + grown.get() * (ANDROID ? 0.5 : 0.2) }],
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
        <Animated.View style={swell}>
          {ANDROID ? (
            <View style={styles.face}>
              <Icon name="microphone" size="button" color={colors.inverse} />
            </View>
          ) : (
            <LiquidGlass style={styles.micGlass}>
              <Icon name="microphone" size="button" />
            </LiquidGlass>
          )}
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
      <LiquidGlass still style={styles.lockGlass}>
        <Icon name="lock" size="text" color={colors.muted} />
        <Icon name="angle-up" size="small" color={colors.muted} />
      </LiquidGlass>
    </Animated.View>
  );
}

/** O microfone vermelho que pulsa enquanto grava. */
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
  return (
    <Animated.View style={style}>
      <Icon name="microphone" size="text" color={colors.alert} />
    </Animated.View>
  );
}

const Time = ({ seconds }: { seconds: number }) => (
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

/** As ondas do que está sendo dito, com as novas entrando pela direita. */
export const Waves = ({ levels }: { levels: number[] }) => (
  <View style={styles.waves}>
    {levels.slice(-SHOWN_BARS).map((level, index) => (
      <View key={index} style={[styles.wave, { height: Math.max(3, level * 26) }]} />
    ))}
  </View>
);

/** A gravação pronta, para ouvir antes de enviar. */
const Recorded = ({ note }: { note: VoiceNote }) => (
  <View style={styles.fill}>
    <AudioStrip
      id="gravacao"
      sound={note.sound}
      load={() => Promise.resolve(note.sound)}
      seconds={note.sound.seconds ?? undefined}
      label="Gravação"
    />
  </View>
);

/**
 * O que ocupa o lugar do campo durante a gravação. No iPhone, só enquanto o dedo está no microfone: com as mãos livres e na
 * revisão, quem aparece é o `VoicePanel`.
 */
export function VoiceBar({ voice, drag }: { voice: Voice; drag: Drag }) {
  const { phase, seconds, levels, note } = voice;
  const backdrop = useBackdrop();
  const { x } = drag;
  const slide = useAnimatedStyle(() => ({
    opacity: interpolate(-x.get(), [0, CANCEL], [1, 0.15]),
    transform: [{ translateX: x.get() * 0.5 }],
  }));
  if (phase === 'idle' || (!ANDROID && isHandsFree(phase))) return null;
  const content =
    phase === 'asking' ? (
      <Text tone="muted" numberOfLines={1} style={styles.inset}>
        Aguardando o microfone…
      </Text>
    ) : phase === 'held' ? (
      <>
        <Time seconds={seconds} />
        <Animated.View style={[styles.cancel, slide]}>
          {ANDROID && <Icon name="angle-left" size="small" color={colors.muted} />}
          <Text tone="muted" numberOfLines={1}>
            Deslize para cancelar
          </Text>
          {!ANDROID && <Icon name="angle-left" size="small" color={colors.muted} />}
        </Animated.View>
      </>
    ) : (
      <>
        <IconButton icon="trash-alt" variant="plain" label="Descartar gravação" onPress={voice.discard} />
        {phase === 'review' && note ? (
          <Recorded note={note} />
        ) : (
          <>
            <Time seconds={seconds} />
            <Waves levels={levels} />
            <IconButton
              icon="stop-circle"
              variant="plain"
              label="Parar e ouvir antes de enviar"
              onPress={() => void voice.review()}
            />
          </>
        )}
      </>
    );
  if (!ANDROID)
    return (
      <LiquidGlass still style={styles.pill}>
        {content}
      </LiquidGlass>
    );
  return <View style={[styles.bar, { backgroundColor: backdrop }]}>{content}</View>;
}

/**
 * No iPhone, a gravação com as mãos livres toma o lugar da caixa inteira, em duas linhas: o tempo e as ondas e, embaixo, a
 * lixeira, o parar e o enviar. Parada, a primeira linha toca o que foi gravado.
 */
export function VoicePanel({ voice }: { voice: Voice }) {
  const { phase, seconds, levels, note } = voice;
  const recorded = phase === 'review' ? note : null;
  return (
    <LiquidGlass still style={styles.panel}>
      <View style={styles.panelLine}>
        {recorded ? (
          <Recorded note={recorded} />
        ) : (
          <>
            <Time seconds={seconds} />
            <Waves levels={levels} />
          </>
        )}
      </View>
      <View style={styles.panelActions}>
        <IconButton icon="trash-alt" label="Descartar gravação" onPress={voice.discard} />
        {!recorded && (
          <PressScale
            to={0.88}
            accessibilityRole="button"
            accessibilityLabel="Parar e ouvir antes de enviar"
            onPress={() => void voice.review()}
            style={styles.stop}
          >
            <Icon name="stop-circle" size="button" color={colors.alert} />
          </PressScale>
        )}
        <SendButton label="Enviar mensagem de voz" onPress={() => void voice.send()} />
      </View>
    </LiquidGlass>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  mic: { width: MIC, height: MIC, alignItems: 'center', justifyContent: 'center' },
  micGlass: {
    width: MIC,
    height: MIC,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: MIC / 2,
  },
  face: {
    width: MIC,
    height: MIC,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: MIC / 2,
    backgroundColor: colors.primary,
  },
  off: { opacity: 0.45 },
  lock: { position: 'absolute', bottom: MIC + space.xxl },
  lockGlass: {
    width: 40,
    height: 72,
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    borderRadius: 20,
  },
  bar: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    height: MIC,
    paddingHorizontal: space.xs,
    borderRadius: MIC / 2,
  },
  panel: {
    gap: space.sm,
    padding: space.sm,
    borderRadius: radius.card,
    borderCurve: 'continuous',
  },
  panelLine: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: size.touch },
  panelActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stop: {
    width: size.touch,
    height: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: size.touch / 2,
  },
  inset: { paddingLeft: space.md },
  time: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingLeft: space.md },
  digits: { fontVariant: ['tabular-nums'] },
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
