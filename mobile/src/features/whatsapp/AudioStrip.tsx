import { duration } from '@orvya/shared/whatsapp';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Glyph } from '@/components/Icon';
import { Text } from '@/components/Text';
import { errorMessage } from '@/lib/errors';
import { haptics } from '@/lib/haptics';
import { useToast } from '@/components/Toast';
import { alpha, colors, space, type Color } from '@/theme';
import type { Sound } from './media';
import { isTurn, newTurn, nextRate, pause, play, seek, usePlayback, usePlaybackRate } from './playback';

/** A foto de quem falou, um pouco mais alta que as ondas. */
export const SPEAKER = 46;
const WAVE = 28;
const KNOB = 12;
/** Sem o desenho do áudio (um MP3, por exemplo), as barras ficam baixas e iguais. */
const PLAIN = Array<number>(40).fill(0.12);
/** Abaixo disto é silêncio, e a barra vira um ponto. */
const DOT = 2.5;

/** As barras que ainda não tocaram: transparentes, para servir ao balão azul e ao branco. */
const QUIET = alpha(colors.muted, 0.5);

/** Tocar e pausar um áudio que talvez ainda precise ser baixado. */
export function useAudio(id: string, load: () => Promise<Sound>) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const playback = usePlayback(id);
  const start = async (from?: number) => {
    // Tocar outro para o que estava tocando, mesmo que este ainda precise ser baixado.
    if (!playback.playing) pause();
    const mine = newTurn();
    setLoading(true);
    try {
      const { uri } = await load();
      // A pessoa saiu da conversa, tocou em outro ou começou a gravar enquanto este baixava.
      if (isTurn(mine))
        await play(id, uri, {
          from,
          mine,
          failed: () => void toast.error('Não foi possível tocar este áudio.'),
        });
    } catch (error) {
      if (isTurn(mine)) toast.error(errorMessage(error));
    } finally {
      setLoading(false);
    }
  };
  return { ...playback, loading, start, toggle: () => (playback.playing ? pause() : void start()) };
}

/**
 * Áudio no desenho do WhatsApp: tocar, as ondas com a posição, que se arrasta com o dedo, e a duração. Tocando, a foto de quem
 * falou dá lugar à velocidade.
 */
export function AudioStrip({
  id,
  sound,
  load,
  seconds,
  label,
  avatar,
  avatarEnd,
  meta,
  accent = colors.link,
  onLongPress,
}: {
  id: string;
  sound: Sound | undefined;
  load: () => Promise<Sound>;
  /** Duração conhecida (a gravação), enquanto o arquivo não informa a dele. */
  seconds?: number;
  label: string;
  avatar?: ReactNode;
  /** A foto depois do áudio, como nas mensagens recebidas. */
  avatarEnd?: boolean;
  /** Hora e situação, na linha da duração. */
  meta?: ReactNode;
  /** A cor do ponto que marca a posição. */
  accent?: Color;
  /** Segurar o botão ou as ondas faz o mesmo que segurar o balão. */
  onLongPress?: () => void;
}) {
  const { playing, at, total, loading, start, toggle } = useAudio(id, load);
  const rate = usePlaybackRate();
  const [width, setWidth] = useState(0);
  const [dragged, setDragged] = useState<number | null>(null);
  const length = total || sound?.seconds || seconds || 0;
  const part = dragged ?? (length ? Math.min(1, at / length) : 0);
  const bars = sound?.bars ?? PLAIN;
  const move = (x: number) => Math.min(1, Math.max(0, width ? x / width : 0));
  const land = (to: number) => {
    setDragged(null);
    if (!length) return;
    haptics.selection();
    if (playing || at > 0) seek(to * length);
    else void start(to * length);
  };
  const drag = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-4, 4])
    .failOffsetY([-12, 12])
    .onUpdate(({ x }) => setDragged(move(x)))
    .onEnd(({ x }) => land(move(x)))
    .onFinalize(() => setDragged(null));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd(({ x }) => land(move(x)));

  const side = avatar && (
    <View style={[styles.side, avatarEnd ? styles.sideEnd : styles.sideStart]}>
      {playing || at > 0 ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Velocidade: ${rate.toLocaleString('pt-BR')}×. Mudar`}
          hitSlop={8}
          onPress={nextRate}
          style={styles.rate}
        >
          <Text variant="smallStrong" maxFontSizeMultiplier={1}>
            {`${rate.toLocaleString('pt-BR')}×`}
          </Text>
        </Pressable>
      ) : (
        avatar
      )}
    </View>
  );
  return (
    <View style={styles.row}>
      {!avatarEnd && side}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={playing ? `Pausar ${label.toLowerCase()}` : `Tocar ${label.toLowerCase()}`}
        accessibilityState={{ busy: loading }}
        android_ripple={undefined}
        hitSlop={8}
        onPress={toggle}
        onLongPress={onLongPress}
        style={styles.play}
      >
        {loading ? (
          <ActivityIndicator size="small" color={colors.muted} />
        ) : (
          <Glyph name={playing ? 'pause-full' : 'play-full'} size={26} color={colors.muted} />
        )}
      </Pressable>
      <View style={styles.track}>
        <GestureDetector gesture={Gesture.Exclusive(drag, tap)}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="Posição do áudio"
            accessibilityValue={{ text: `${duration(part * length)} de ${duration(length)}` }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={({ nativeEvent }) =>
              land(Math.min(1, Math.max(0, part + (nativeEvent.actionName === 'increment' ? 0.1 : -0.1))))
            }
            onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
            style={styles.wave}
          >
            {bars.map((bar, index) => (
              <View
                key={index}
                style={[
                  styles.bar,
                  {
                    height: bar < 0.1 ? DOT : Math.max(DOT, Math.round(bar * WAVE)),
                    backgroundColor: index / bars.length < part ? colors.muted : QUIET,
                  },
                ]}
              />
            ))}
            <View
              pointerEvents="none"
              style={[styles.knob, { left: part * Math.max(0, width - KNOB), backgroundColor: accent }]}
            />
          </View>
        </GestureDetector>
        <View style={styles.foot}>
          <Text variant="small" tone="muted">
            {duration(playing || at > 0 || dragged !== null ? part * length : length)}
          </Text>
          {meta}
        </View>
      </View>
      {avatarEnd && side}
    </View>
  );
}

const styles = StyleSheet.create({
  // O tocar fica na linha das ondas, e a duração, embaixo delas; a foto, no meio das duas.
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  side: { width: SPEAKER, height: SPEAKER, marginTop: -4, alignItems: 'center', justifyContent: 'center' },
  sideStart: { marginRight: space.md },
  sideEnd: { marginLeft: 22 },
  rate: {
    minWidth: 40,
    alignItems: 'center',
    paddingHorizontal: space.sm,
    paddingVertical: 3,
    borderRadius: 12,
    backgroundColor: colors.neutralPressed,
  },
  play: { width: 40, height: WAVE, marginRight: space.xs, alignItems: 'center', justifyContent: 'center' },
  track: { flex: 1, minWidth: 0 },
  wave: { height: WAVE, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bar: { width: 2.5, borderRadius: 1.25 },
  knob: {
    position: 'absolute',
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
  },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
});
