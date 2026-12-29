import { hour } from '@orvya/shared/whatsapp';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Button } from '@/components/Button';
import { LiquidGlass } from '@/components/Glass';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { authenticatedSource } from '@/lib/api';
import { errorMessage } from '@/lib/errors';
import { localFile, shareFile } from '@/lib/files';
import { alpha, colors, gradient, size, space } from '@/theme';
import { motion } from '@/theme/motion';
import { mediaLabel, mediaPath, mediaRequest } from './media';
import { PlayMark } from './MessageMedia';
import type { Message } from './types';

const ANDROID = Platform.OS === 'android';
const MAX_ZOOM = 5;
/** A miniatura embaixo da foto; a do que está na tela é mais larga, com um respiro dos lados. */
const THUMB = { width: 32, height: 44, current: 44 };

/**
 * Fotos e vídeos da conversa na tela inteira: passa de um para outro com o dedo ou pelas
 * miniaturas, amplia com dois dedos e fecha arrastando para baixo. Dali se responde, encaminha e compartilha, com os botões no
 * lugar de cada WhatsApp: embaixo no iPhone; no Android, no alto, com o responder embaixo.
 */
export function MediaViewer({
  items,
  start,
  authorOf,
  canReply,
  canForward,
  onReply,
  onForward,
  onClose,
}: {
  /** Todas as fotos e os vídeos já recebidos, na ordem da conversa. */
  items: Message[];
  /** O que a pessoa tocou. */
  start: string;
  authorOf: (message: Message) => string;
  canReply: (message: Message) => boolean;
  canForward: (message: Message) => boolean;
  onReply: (message: Message) => void;
  onForward: (message: Message) => void;
  onClose: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const pages = useRef<FlatList<Message>>(null);
  const strip = useRef<ComponentRef<typeof ScrollView>>(null);
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      items.findIndex(({ id }) => id === start),
    ),
  );
  const [bars, setBars] = useState(true);
  const [zoomed, setZoomed] = useState(false);
  const [sharing, setSharing] = useState(false);
  const current = items[Math.min(index, items.length - 1)];
  if (!current) return null;
  const show = (at: number) => {
    setIndex(at);
    pages.current?.scrollToOffset({ offset: at * width, animated: false });
  };
  /** A miniatura do que está na tela fica no meio da faixa. */
  const follow = (at: number, animated = true) =>
    strip.current?.scrollTo({ x: at * (THUMB.width + space.xs), animated });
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
    <Bar icon="share-alt" label="Compartilhar ou salvar" busy={sharing} onPress={() => void share()} />
  );
  const forwardButton = canForward(current) && (
    <Bar icon="forward" label="Encaminhar" onPress={() => onForward(current)} />
  );
  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      supportedOrientations={['portrait', 'landscape']}
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.screen}>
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
          onMomentumScrollEnd={({ nativeEvent }) => {
            const at = Math.max(0, Math.round(nativeEvent.contentOffset.x / width));
            setIndex(at);
            follow(at);
          }}
          renderItem={({ item, index: at }) => (
            <View style={{ width, height }}>
              {item.type === 'video' ? (
                <Video message={item} active={at === index} />
              ) : (
                <Zoom onTap={() => setBars(!bars)} onZoom={setZoomed} onClose={onClose}>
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
        {bars && (
          <View style={[styles.top, { paddingTop: insets.top + space.xs }]}>
            <Bar icon="times" label="Fechar" onPress={onClose} />
            <View style={styles.titles}>
              <Text variant="strong" tone="inverse" align="center" numberOfLines={1}>
                {authorOf(current)}
              </Text>
              <Text variant="small" tone="inverse" align="center" numberOfLines={1}>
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
          </View>
        )}
        {bars && (
          <View style={[styles.foot, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
            {!!current.body && (
              <Text variant="input" tone="inverse" align="center" numberOfLines={4} style={styles.caption}>
                {current.body}
              </Text>
            )}
            {items.length > 1 && (
              <ScrollView
                ref={strip}
                horizontal
                showsHorizontalScrollIndicator={false}
                onLayout={() => follow(index, false)}
                contentContainerStyle={[styles.strip, { paddingHorizontal: (width - THUMB.current) / 2 }]}
              >
                {items.map((item, at) => (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${mediaLabel(item.type)} ${at + 1} de ${items.length}`}
                    accessibilityState={{ selected: at === index }}
                    onPress={() => {
                      show(at);
                      follow(at);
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
                ))}
              </ScrollView>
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
                {canReply(current) && <Bar icon="reply" label="Responder" onPress={() => onReply(current)} />}
                {forwardButton}
              </View>
            )}
          </View>
        )}
      </GestureHandlerRootView>
    </Modal>
  );
}

/** Botão redondo de vidro escuro, por cima da foto. */
export function Bar({
  icon,
  label,
  busy,
  onPress,
}: {
  icon: IconName;
  label: string;
  busy?: boolean;
  onPress: () => void;
}) {
  return (
    <LiquidGlass dark style={styles.button}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy: !!busy }}
        disabled={busy}
        onPress={onPress}
        style={styles.press}
      >
        {busy ? (
          <ActivityIndicator color={colors.inverse} />
        ) : (
          <Icon name={icon} size="button" color={colors.inverse} />
        )}
      </Pressable>
    </LiquidGlass>
  );
}

/** Foto que amplia com dois dedos ou dois toques e, no tamanho normal, fecha ao ser arrastada para baixo. */
function Zoom({
  onTap,
  onZoom,
  onClose,
  children,
}: {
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
    })
    .onEnd(({ translationY, velocityY }) => {
      if (Math.abs(translationY) > 120 || Math.abs(velocityY) > 900) {
        y.set(withTiming(Math.sign(translationY) * height, { duration: 180 }));
        scheduleOnRN(onClose);
      } else y.set(withSpring(0, motion.slide));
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
        <Text tone="inverse" align="center">
          {errorMessage(file.error)}
        </Text>
        <Button title="Tentar de novo" variant="neutral" onPress={() => void file.refetch()} />
      </View>
    );
  if (!file.data || !active)
    return (
      <View style={styles.center} accessible accessibilityLabel="Baixando o vídeo">
        <ActivityIndicator size="large" color={colors.inverse} />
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
  screen: { flex: 1, backgroundColor: colors.media },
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
    // Só o bastante para o nome e a data se lerem sobre uma foto clara: o vidro dos botões mostra a foto por baixo.
    ...gradient('to bottom', alpha(colors.media, 0.6), alpha(colors.media, 0)),
  },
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
    backgroundColor: alpha(colors.media, 0.55),
  },
  caption: { paddingHorizontal: space.lg },
  strip: { alignItems: 'center', gap: space.xs },
  thumb: {
    width: THUMB.width,
    height: THUMB.height,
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
