import { hour } from '@orvya/shared/whatsapp';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Button } from '@/components/Button';
import { LiquidGlass } from '@/components/Glass';
import { Glyph, Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { authenticatedSource } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { localFile, shareFile } from '@/lib/files';
import { alpha, colors, gradient, size, space } from '@/theme';
import { motion } from '@/theme/motion';
import { knownSize, mediaLabel, mediaPath, mediaRequest } from './media';
import type { Rect } from './MessageFocus';
import { PlayMark } from './MessageMedia';
import type { Message } from './types';

const ANDROID = Platform.OS === 'android';
const MAX_ZOOM = 5;
/** A foto cresce do balão até a tela inteira e volta para ele. */
const GROW = { duration: 260, reduceMotion: ReduceMotion.System };
/** As duas reações à mão ao lado do "Responder…". */
const HANDY: [emoji: string, name: string][] = [
  ['❤️', 'Coração'],
  ['🙏', 'Obrigado'],
];
/** A miniatura embaixo da foto; a do que está na tela é mais larga, com um respiro dos lados. */
const THUMB = { width: 32, height: 44, current: 44 };
/** De uma miniatura à seguinte, e o que a da foto na tela tem a mais. */
const STEP = THUMB.width + space.xs;
const WIDER = THUMB.current - THUMB.width;
/** O que está à vista não sai do lugar quando entram fotos mais antigas. */
const KEEP_PLACE = { minIndexForVisible: 0 };

/**
 * Fotos e vídeos da conversa na tela inteira: a foto cresce do balão e volta para ele. Passa de um para outro com o dedo ou pelas
 * miniaturas, amplia com dois dedos e fecha arrastando para baixo. Dali se responde, reage, encaminha e compartilha, com os botões
 * no lugar de cada WhatsApp: embaixo no iPhone; no Android, no alto, com o responder embaixo. No iPhone, o fundo é o da tela, e
 * um toque esconde tudo e o deixa preto.
 */
export function MediaViewer({
  items,
  start,
  from,
  authorOf,
  canReply,
  canForward,
  onReply,
  onReact,
  onMoreReactions,
  onForward,
  onClose,
}: {
  /** Todas as fotos e os vídeos já recebidos, na ordem da conversa. */
  items: Message[];
  /** O que a pessoa tocou. */
  start: string;
  /** Onde a foto está na conversa. Sem isto, tudo aparece no lugar. */
  from?: Rect;
  authorOf: (message: Message) => string;
  canReply: (message: Message) => boolean;
  canForward: (message: Message) => boolean;
  onReply: (message: Message) => void;
  onReact: (message: Message, emoji: string) => void;
  /** Abre a lista completa de emojis. */
  onMoreReactions: (message: Message) => void;
  onForward: (message: Message) => void;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const pages = useRef<FlatList<Message>>(null);
  const strip = useRef<FlatList<Message>>(null);
  /**
   * O que está na tela e a posição dele, que muda quando chegam fotos mais antigas ou uma delas é apagada. `moves` conta
   * essas mudanças, em que a lista precisa ir até ele: com o dedo, ela já parou no lugar.
   */
  const [shown, setShown] = useState({ id: start, at: 0, moves: 0 });
  const found = items.findIndex(({ id }) => id === shown.id);
  // Apagada a que estava na tela, entra a seguinte, que ficou no lugar dela.
  const index = found < 0 ? Math.min(shown.at, items.length - 1) : found;
  const current = items[index];
  if (current && (current.id !== shown.id || index !== shown.at))
    setShown({ id: current.id, at: index, moves: shown.moves + 1 });
  const [bars, setBars] = useState(true);
  const [zoomed, setZoomed] = useState(false);
  const [sharing, setSharing] = useState(false);
  /** 0, no balão; 1, na tela inteira. */
  const grown = useSharedValue(0);
  /** Quanto a foto foi arrastada: a conversa aparece por trás. */
  const pulled = useSharedValue(0);
  /** Outra foto está na tela: ela não tem para onde voltar. */
  const moved = useSharedValue(false);
  const closing = useRef(false);
  useEffect(() => {
    grown.set(withTiming(1, GROW));
  }, [grown]);
  /** 1, com os botões à vista: o fundo é o da tela. Sem eles, preto, como sempre no Android. */
  const light = useSharedValue(ANDROID ? 0 : 1);
  useEffect(() => {
    light.set(withTiming(bars && !ANDROID ? 1 : 0, { duration: 180, reduceMotion: ReduceMotion.System }));
  }, [bars, light]);
  const natural = knownSize(start);
  /** A largura da foto na tela inteira, de que sai o tamanho com que ela começa. */
  const full = natural ? Math.min(width, (height * natural.width) / natural.height) : width;
  const small = from && {
    x: from.x + from.width / 2 - width / 2,
    y: from.y + from.height / 2 - height / 2,
    scale: from.width / full,
  };
  const growing = useAnimatedStyle(() => {
    const part = grown.get();
    const back = small && !moved.get() ? small : null;
    return {
      opacity: back ? 1 : part,
      transform: [
        { translateX: back ? back.x * (1 - part) : 0 },
        { translateY: back ? back.y * (1 - part) : 0 },
        { scale: back ? back.scale + (1 - back.scale) * part : 1 },
      ],
    };
  });
  const behind = useAnimatedStyle(() => ({
    opacity: grown.get() * (1 - Math.min(1, Math.abs(pulled.get()) / (height * 0.7))),
  }));
  const lit = useAnimatedStyle(() => ({ opacity: light.get() }));
  const around = useAnimatedStyle(() => ({ opacity: grown.get() }));
  const turn = (at: number) => pages.current?.scrollToOffset({ offset: at * width, animated: false });
  /** A miniatura do que está na tela fica no meio da faixa. */
  const follow = (at: number, animated: boolean) =>
    strip.current?.scrollToOffset({ offset: at * STEP, animated });
  const place = useEffectEvent(() => {
    turn(index);
    follow(index, false);
  });
  useEffect(() => place(), [shown.moves, width]);
  if (!current) return null;
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    moved.set(current.id !== start);
    grown.set(
      withTiming(0, GROW, () => {
        'worklet';
        scheduleOnRN(onClose);
      }),
    );
  };
  const land = (at: number) => {
    if (items[at]) setShown({ ...shown, id: items[at].id, at });
    follow(at, true);
  };
  const share = async () => {
    setSharing(true);
    try {
      await shareFile(mediaRequest(current));
    } catch (error) {
      toast.error(error);
    } finally {
      setSharing(false);
    }
  };
  const shareButton = (
    <Bar
      light={!ANDROID}
      icon={ANDROID ? 'share-alt' : 'share-up'}
      label="Compartilhar ou salvar"
      busy={sharing}
      onPress={() => void share()}
    />
  );
  const forwardButton = canForward(current) && (
    <Bar light={!ANDROID} icon="forward" label="Encaminhar" onPress={() => onForward(current)} />
  );
  const ours = current.reactions.out;
  const nameTone = ANDROID ? 'inverse' : 'default';
  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="none"
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={close}
    >
      <GestureHandlerRootView style={styles.screen}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.behind, behind]}>
          <Animated.View style={[StyleSheet.absoluteFill, styles.lit, lit]} />
        </Animated.View>
        <Animated.View style={[styles.screen, growing]}>
          <FlatList
            ref={pages}
            data={items}
            horizontal
            pagingEnabled
            scrollEnabled={!zoomed}
            keyExtractor={({ id }) => id}
            showsHorizontalScrollIndicator={false}
            initialScrollIndex={index}
            getItemLayout={(_data, at) => ({ length: width, offset: width * at, index: at })}
            initialNumToRender={1}
            windowSize={3}
            maintainVisibleContentPosition={KEEP_PLACE}
            onMomentumScrollEnd={({ nativeEvent }) =>
              land(Math.max(0, Math.round(nativeEvent.contentOffset.x / width)))
            }
            renderItem={({ item, index: at }) => (
              <View style={{ width, height }}>
                {item.type === 'video' ? (
                  <Video message={item} active={at === index} />
                ) : (
                  <Zoom pulled={pulled} onTap={() => setBars(!bars)} onZoom={setZoomed} onClose={onClose}>
                    <Image
                      source={authenticatedSource(mediaPath(item.id))}
                      style={{ width, height }}
                      contentFit="contain"
                      cachePolicy="memory"
                      accessibilityLabel={item.body || mediaLabel(item.type)}
                    />
                  </Zoom>
                )}
              </View>
            )}
          />
        </Animated.View>
        {bars && (
          <Animated.View
            style={[
              styles.top,
              ANDROID ? styles.topDark : styles.topLight,
              { paddingTop: insets.top + space.xs },
              around,
            ]}
          >
            <Bar light={!ANDROID} icon="back" label="Voltar" onPress={close} />
            <View style={styles.titles}>
              <Text variant="input" tone={nameTone} align="center" numberOfLines={1}>
                {authorOf(current)}
              </Text>
              <Text variant="small" tone={nameTone} align="center" numberOfLines={1}>
                {`${new Date(current.sentAt).toLocaleDateString('pt-BR')}, ${hour(current.sentAt)}`}
              </Text>
            </View>
            {ANDROID ? (
              <>
                {forwardButton}
                {shareButton}
              </>
            ) : (
              // O nome fica no meio da tela, com o mesmo espaço dos dois lados.
              <View style={styles.button} />
            )}
          </Animated.View>
        )}
        {bars && (
          <Animated.View
            style={[
              styles.foot,
              ANDROID || current.body ? styles.footDark : styles.footFade,
              { paddingBottom: Math.max(insets.bottom, space.md) },
              around,
            ]}
          >
            {!!current.body && (
              <Text variant="input" tone="inverse" align="center" numberOfLines={4} style={styles.caption}>
                {current.body}
              </Text>
            )}
            {!ANDROID && canReply(current) && (
              <View style={styles.answer}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Responder"
                  onPress={() => onReply(current)}
                  style={styles.answerText}
                >
                  <Text variant="input" tone="inverse" maxFontSizeMultiplier={1.3}>
                    Responder…
                  </Text>
                </Pressable>
                {HANDY.map(([emoji, name]) => (
                  <Pressable
                    key={emoji}
                    accessibilityRole="button"
                    accessibilityLabel={emoji === ours ? `Tirar ${name}` : `Reagir: ${name}`}
                    accessibilityState={{ selected: emoji === ours }}
                    onPress={() => onReact(current, emoji)}
                    style={[styles.emoji, emoji === ours && styles.given]}
                  >
                    <Text variant="title" maxFontSizeMultiplier={1}>
                      {emoji}
                    </Text>
                  </Pressable>
                ))}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Escolher outra reação"
                  onPress={() => onMoreReactions(current)}
                  style={styles.emoji}
                >
                  <Glyph name="react" size={26} color={colors.inverse} />
                </Pressable>
              </View>
            )}
            {items.length > 1 && (
              <FlatList
                ref={strip}
                data={items}
                horizontal
                keyExtractor={({ id }) => id}
                showsHorizontalScrollIndicator={false}
                initialScrollIndex={index}
                getItemLayout={(_data, at) => ({
                  length: STEP + (at === index ? WIDER : 0),
                  offset: STEP * at + (at > index ? WIDER : 0),
                  index: at,
                })}
                // Cada miniatura é a foto inteira, baixada: só entram as que estão perto.
                windowSize={3}
                contentContainerStyle={[styles.strip, { paddingHorizontal: (width - THUMB.current) / 2 }]}
                renderItem={({ item, index: at }) => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${mediaLabel(item.type)} ${at + 1} de ${items.length}`}
                    accessibilityState={{ selected: at === index }}
                    onPress={() => {
                      land(at);
                      turn(at);
                    }}
                    style={[styles.thumb, at === index && styles.chosen]}
                  >
                    {item.type === 'video' ? (
                      <PlayMark side={20} />
                    ) : (
                      <Image
                        source={authenticatedSource(mediaPath(item.id))}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        cachePolicy="memory"
                        recyclingKey={item.id}
                      />
                    )}
                  </Pressable>
                )}
              />
            )}
            {ANDROID ? (
              canReply(current) && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => onReply(current)}
                  style={({ pressed }) => [styles.reply, pressed && styles.pressed]}
                >
                  <Icon name="reply" color={colors.inverse} />
                  <Text variant="medium" tone="inverse">
                    Responder
                  </Text>
                </Pressable>
              )
            ) : (
              <View style={styles.actions}>
                {shareButton}
                <View style={styles.titles} />
                {forwardButton}
              </View>
            )}
          </Animated.View>
        )}
      </GestureHandlerRootView>
    </Modal>
  );
}

/** Botão redondo de vidro por cima da foto: escuro ou, com `light`, o branco de sempre. */
export function Bar({
  icon,
  label,
  light,
  busy,
  onPress,
}: {
  icon: IconName;
  label: string;
  light?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  const ink = light ? colors.action : colors.inverse;
  return (
    <LiquidGlass dark={!light} style={styles.button}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy: !!busy }}
        disabled={busy}
        onPress={onPress}
        style={styles.press}
      >
        {busy ? <ActivityIndicator color={ink} /> : <Icon name={icon} size="button" color={ink} />}
      </Pressable>
    </LiquidGlass>
  );
}

/** Foto que amplia com dois dedos ou dois toques e, no tamanho normal, fecha ao ser arrastada para baixo. */
function Zoom({
  pulled,
  onTap,
  onZoom,
  onClose,
  children,
}: {
  /** Quanto a foto foi arrastada para fechar. */
  pulled: SharedValue<number>;
  onTap: () => void;
  onZoom: (zoomed: boolean) => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const [zoomed, setZoomed] = useState(false);
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const from = useSharedValue({ scale: 1, x: 0, y: 0 });
  const tell = (on: boolean) => {
    setZoomed(on);
    onZoom(on);
  };
  const settle = () => {
    'worklet';
    const to = Math.min(MAX_ZOOM, Math.max(1, scale.get()));
    const roomX = (width * (to - 1)) / 2;
    const roomY = (height * (to - 1)) / 2;
    scale.set(withSpring(to, motion.slide));
    x.set(withSpring(Math.min(roomX, Math.max(-roomX, x.get())), motion.slide));
    y.set(withSpring(Math.min(roomY, Math.max(-roomY, y.get())), motion.slide));
    scheduleOnRN(tell, to > 1.01);
  };
  const begin = () => {
    'worklet';
    from.set({ scale: scale.get(), x: x.get(), y: y.get() });
  };
  const pinch = Gesture.Pinch()
    .onStart(begin)
    .onUpdate((event) => {
      scale.set(Math.max(0.8, from.get().scale * event.scale));
    })
    .onEnd(settle);
  const drag = Gesture.Pan()
    .enabled(zoomed)
    .onStart(begin)
    .onUpdate(({ translationX, translationY }) => {
      x.set(from.get().x + translationX);
      y.set(from.get().y + translationY);
    })
    .onEnd(settle);
  const down = Gesture.Pan()
    .enabled(!zoomed)
    .maxPointers(1)
    .activeOffsetY([-16, 16])
    .failOffsetX([-16, 16])
    .onUpdate(({ translationY }) => {
      y.set(translationY);
      pulled.set(translationY);
    })
    .onEnd(({ translationY, velocityY }) => {
      if (Math.abs(translationY) > 120 || Math.abs(velocityY) > 900) {
        pulled.set(withTiming(height, { duration: 180 }));
        y.set(
          withTiming(Math.sign(translationY) * height, { duration: 180 }, () => {
            'worklet';
            scheduleOnRN(onClose);
          }),
        );
      } else {
        pulled.set(withSpring(0, motion.slide));
        y.set(withSpring(0, motion.slide));
      }
    });
  const twice = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((event) => {
      if (scale.get() > 1.01) {
        scale.set(1);
        x.set(0);
        y.set(0);
      } else {
        scale.set(2.5);
        x.set((width / 2 - event.x) * 1.5);
        y.set((height / 2 - event.y) * 1.5);
      }
      settle();
    });
  const once = Gesture.Tap().onEnd(() => {
    scheduleOnRN(onTap);
  });
  const moved = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));
  return (
    <GestureDetector
      gesture={Gesture.Race(Gesture.Simultaneous(pinch, drag), down, Gesture.Exclusive(twice, once))}
    >
      <Animated.View style={moved}>{children}</Animated.View>
    </GestureDetector>
  );
}

/** O vídeo é baixado inteiro antes de tocar: a API não o entrega aos pedaços. */
function Video({ message, active }: { message: Message; active: boolean }) {
  const file = useQuery({
    queryKey: ['whatsapp-video', message.id],
    queryFn: () => localFile(mediaRequest(message)),
    enabled: active,
    staleTime: Infinity,
  });
  if (file.error)
    return (
      <View style={styles.center}>
        <Text tone={ANDROID ? 'inverse' : 'default'} align="center">
          {errorMessage(file.error)}
        </Text>
        <Button title="Tentar de novo" variant="neutral" onPress={() => void file.refetch()} />
      </View>
    );
  if (!file.data || !active)
    return (
      <View style={styles.center} accessible accessibilityLabel="Baixando o vídeo">
        <ActivityIndicator size="large" color={ANDROID ? colors.inverse : colors.muted} />
      </View>
    );
  return <Player uri={file.data} label={message.body || 'Vídeo'} style={styles.video} />;
}

export function Player({
  uri,
  label,
  paused,
  style,
}: {
  uri: string;
  label: string;
  /** Espera a pessoa tocar. */
  paused?: boolean;
  style: StyleProp<ViewStyle>;
}) {
  const player = useVideoPlayer(uri, (created) => {
    if (!paused) created.play();
  });
  return (
    <VideoView
      player={player}
      style={style}
      contentFit="contain"
      nativeControls
      allowsPictureInPicture={false}
      accessibilityLabel={label}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  behind: { backgroundColor: colors.media },
  lit: { backgroundColor: colors.background },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingBottom: space.xxl,
  },
  // Só o bastante para o nome e a data se lerem sobre a foto, que aparece por baixo do vidro dos botões.
  topDark: gradient('to bottom', alpha(colors.media, 0.6), alpha(colors.media, 0)),
  topLight: gradient('to bottom', alpha(colors.background, 0.92), alpha(colors.background, 0)),
  titles: { flex: 1, minWidth: 0 },
  button: { width: size.touch, height: size.touch, borderRadius: size.touch / 2 },
  press: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  foot: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    gap: space.md,
    paddingTop: space.md,
  },
  // Com legenda, o fundo é inteiro escuro, para ela se ler sobre qualquer foto.
  footDark: { backgroundColor: alpha(colors.media, 0.55) },
  footFade: {
    paddingTop: space.xxl * 2,
    ...gradient('to top', alpha(colors.media, 0.6), alpha(colors.media, 0)),
  },
  answer: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: size.touch,
    marginHorizontal: space.md,
    paddingRight: space.sm,
    borderRadius: size.touch / 2,
    backgroundColor: alpha(colors.gray, 0.85),
  },
  answerText: { flex: 1, minHeight: size.touch, justifyContent: 'center', paddingLeft: space.xl },
  emoji: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  given: { backgroundColor: alpha(colors.inverse, 0.28) },
  caption: { paddingHorizontal: space.lg },
  strip: { alignItems: 'center' },
  thumb: {
    width: THUMB.width,
    height: THUMB.height,
    marginRight: space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 4,
    borderCurve: 'continuous',
    backgroundColor: alpha(colors.inverse, 0.16),
  },
  chosen: { width: THUMB.current, borderWidth: 2, borderColor: colors.inverse },
  actions: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg },
  reply: {
    flexDirection: 'row',
    alignSelf: 'center',
    alignItems: 'center',
    gap: space.sm,
    minHeight: size.touch,
    paddingHorizontal: space.xl,
    borderRadius: size.touch / 2,
    backgroundColor: alpha(colors.inverse, 0.18),
  },
  pressed: { opacity: 0.6 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg, padding: space.xxl },
  // Os controles do sistema ficam entre a barra do alto e as miniaturas.
  video: { flex: 1, marginTop: 96, marginBottom: 168 },
});
