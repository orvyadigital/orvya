import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from 'react-native';
import { KeyboardChatScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { Counter } from '@/components/Badge';
import { IconButton } from '@/components/Button';
import { LiquidGlass } from '@/components/Glass';
import { EmptyState, ErrorState } from '@/components/States';
import { Block } from '@/components/Surface';
import { useKeyboardGap } from '@/features/assistente/useKeyboardGap';
import { colors, column, size, space } from '@/theme';
import { flatten, type useMessagesOf } from './api';
import { Chip, Notice, UnreadMark } from './MessageRow';
import { floatingDay, type Entry } from './timeline';

/** Até esta distância do fim, a pessoa está no fim. */
const NEAR_END = 120;
/**
 * O fim da conversa. No iPhone, o teclado aberto o põe num ponto negativo, e o zero esconderia as últimas mensagens atrás dele;
 * o aparelho para no fim de verdade, então basta pedir um ponto bem depois. No Android, ele é sempre o zero.
 */
const END = Platform.OS === 'ios' ? -100_000 : 0;
const scrollToEnd = (list: RefObject<FlatList<Entry> | null>, animated: boolean) =>
  list.current?.scrollToOffset({ offset: END, animated });
/** O que a pessoa lê não sai do lugar quando chega uma mensagem. */
const KEEP_PLACE = { minIndexForVisible: 0 };
/** Quanto a data fica no alto depois que a conversa para de rolar. */
const DAY_LINGERS = 1100;
/** Altura suposta de uma linha que ainda não foi desenhada. */
const USUAL_HEIGHT = 64;
/** Páginas buscadas atrás de uma mensagem citada antes de desistir. */
const SEARCH_PAGES = 15;

export interface ThreadRef {
  toEnd: () => void;
  /** Mostra uma mensagem, buscando as páginas anteriores se for preciso. Devolve se a achou. */
  show: (id: string) => Promise<boolean>;
}

/**
 * As mensagens, da mais nova para a mais antiga numa lista de ponta-cabeça: a conversa já abre no fim, as anteriores entram por
 * cima ao rolar, e nada se move embaixo do dedo de quem lê quando chega uma nova.
 */
export function Thread({
  ref,
  entries,
  query,
  bottom,
  lift,
  notice,
  empty,
  renderEntry,
  onScroll,
}: {
  ref?: Ref<ThreadRef>;
  entries: Entry[];
  query: ReturnType<typeof useMessagesOf>['query'];
  /** Altura da caixa, que flutua sobre o fim da conversa. */
  bottom: number;
  /** Quanto o painel do "+" sobe a caixa: as mensagens sobem junto. */
  lift: SharedValue<number>;
  /** Aviso acima da primeira mensagem. */
  notice?: string | null;
  /** O que fazer numa conversa sem mensagens. */
  empty: string;
  renderEntry: (entry: Entry) => ReactNode;
  onScroll?: () => void;
}) {
  const keyboardGap = useKeyboardGap();
  const list = useRef<FlatList<Entry>>(null);
  const [away, setAway] = useState(false);
  /** A mais nova que a pessoa viu no fim: as que chegam depois contam no botão de descer. */
  const [seen, setSeen] = useState<string>();
  const newest = entries[0]?.key;
  if (!away && newest && seen !== newest) setSeen(newest);
  const at = entries.findIndex(({ key }) => key === seen);
  const fresh =
    away && at > 0 ? entries.slice(0, at).filter(({ message }) => message?.direction === 'IN').length : 0;

  const latest = useRef(entries);
  useEffect(() => {
    latest.current = entries;
  });
  /** Presa ao fim: desce sozinha com o que chega, até a pessoa rolar para cima. */
  const pinned = useRef(true);
  const toEnd = () => {
    pinned.current = true;
    scrollToEnd(list, true);
  };
  useImperativeHandle(ref, () => ({
    toEnd,
    show: async (id) => {
      let page = query;
      for (let count = 0; count < SEARCH_PAGES; count++) {
        const loaded = latest.current.some(({ message }) => message?.id === id);
        if (loaded || !page.hasNextPage || flatten(page.data).some((message) => message.id === id)) break;
        // Durante uma atualização, espera por ela em vez de cancelá-la.
        page = await page.fetchNextPage({ cancelRefetch: false });
      }
      // A página que acabou de chegar entra na lista no próximo desenho.
      await new Promise((resolve) => setTimeout(resolve, 60));
      const index = latest.current.findIndex(({ message }) => message?.id === id);
      if (index < 0) return false;
      pinned.current = false;
      list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
      return true;
    },
  }));

  // Quem envia quer ver a própria mensagem, mesmo que estivesse lendo mais acima. Quem está no fim continua nele quando chega
  // outra ou a caixa muda de altura. A lista não faz isso sozinha: com o teclado aberto, ela iria ao zero, e não ao fim.
  const sending = entries.filter(({ pending }) => pending).length;
  const before = useRef({ newest, sending, bottom });
  useEffect(() => {
    const last = before.current;
    before.current = { newest, sending, bottom };
    const sent = sending > last.sending;
    const arrived = newest !== last.newest;
    if (sent) pinned.current = true;
    if (sent || ((arrived || bottom !== last.bottom) && (pinned.current || !away)))
      scrollToEnd(list, sent || arrived);
  }, [newest, sending, bottom, away]);

  const renderScroll = useCallback(
    // A rolagem sobe junto com o teclado, no mesmo passo da caixa.
    (props: ScrollViewProps) => (
      <KeyboardChatScrollView
        {...props}
        inverted
        offset={keyboardGap}
        extraContentPadding={lift}
        keyboardLiftBehavior="always"
      />
    ),
    [keyboardGap, lift],
  );
  /** A altura de cada linha já desenhada: dela sai a mensagem que está no alto, e a data dela flutua ali. */
  const heights = useRef(new Map<string, number>());
  const [day, setDay] = useState<string | null>(null);
  const dayShown = useSharedValue(0);
  const dayShift = useSharedValue(0);
  const dragged = useRef(false);
  const settled = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(settled.current), []);
  const fade = (to: 0 | 1) =>
    dayShown.set(withTiming(to, { duration: to ? 140 : 260, reduceMotion: ReduceMotion.System }));
  const floatDay = ({ contentOffset, layoutMeasurement }: NativeScrollEvent) => {
    // Só quando é a pessoa que rola: descer para a própria mensagem não acende a data.
    if (!dragged.current) return;
    // De ponta-cabeça, a distância conta do fim da conversa, depois do espaço da caixa.
    const edge = contentOffset.y + layoutMeasurement.height - space.sm - (bottom + space.sm);
    const found = floatingDay(entries, edge, (key) => heights.current.get(key) ?? USUAL_HEIGHT);
    dayShift.set(found?.shift ?? 0);
    if (found && found.day !== day) setDay(found.day);
    fade(found ? 1 : 0);
    clearTimeout(settled.current);
    settled.current = setTimeout(() => {
      dragged.current = false;
      fade(0);
    }, DAY_LINGERS);
  };
  const dayStyle = useAnimatedStyle(() => ({
    opacity: dayShown.get(),
    transform: [{ translateY: dayShift.get() }],
  }));
  const scrolled = ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    floatDay(nativeEvent);
    // Com o teclado aberto no iPhone, a distância conta do fim que ele empurrou.
    const next = nativeEvent.contentOffset.y + (nativeEvent.contentInset?.top ?? 0) > NEAR_END;
    if (dragged.current) pinned.current = !next;
    if (next !== away) setAway(next);
  };
  const lifted = useAnimatedStyle(() => ({ transform: [{ translateY: -lift.get() }] }));
  const { hasNextPage, isFetching, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  const canLoad = hasNextPage && !isFetchNextPageError;
  // Pedir as antigas durante uma atualização a cancelaria, e a mensagem que acabou de chegar não apareceria.
  const waiting = useRef(false);
  const older = () => {
    if (!canLoad || isFetchingNextPage) return;
    if (isFetching) waiting.current = true;
    else void fetchNextPage();
  };
  useEffect(() => {
    if (isFetching || !waiting.current) return;
    waiting.current = false;
    if (canLoad) void fetchNextPage();
  }, [canLoad, isFetching, fetchNextPage]);

  if (!entries.length)
    return (
      <View style={[styles.fill, styles.center, { paddingBottom: bottom }]}>
        {!query.error && query.isPending ? (
          <ActivityIndicator color={colors.muted} />
        ) : (
          // Num bloco: escrito direto no fundo da conversa, o texto se misturaria com o desenho dele.
          <Block style={styles.card}>
            {query.error ? (
              <ErrorState compact error={query.error} onRetry={() => void query.refetch()} />
            ) : (
              <EmptyState compact title="Nenhuma mensagem ainda" description={notice ?? empty} />
            )}
          </Block>
        )}
      </View>
    );
  return (
    <View style={styles.fill}>
      <FlatList
        ref={list}
        testID="mensagens"
        inverted
        data={entries}
        keyExtractor={({ key }) => key}
        renderItem={({ item }) => (
          <View
            onLayout={({ nativeEvent }) => {
              heights.current.set(item.key, nativeEvent.layout.height);
            }}
            style={item.first ? styles.turn : undefined}
          >
            {!!item.day && <Chip>{item.day}</Chip>}
            {item.unread > 0 && <UnreadMark count={item.unread} unheard={item.unheard} />}
            {renderEntry(item)}
          </View>
        )}
        renderScrollComponent={renderScroll}
        maintainVisibleContentPosition={KEEP_PLACE}
        initialNumToRender={18}
        maxToRenderPerBatch={12}
        windowSize={11}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        scrollEventThrottle={16}
        onScroll={scrolled}
        onScrollBeginDrag={() => {
          dragged.current = true;
          onScroll?.();
        }}
        onEndReached={older}
        onEndReachedThreshold={1.2}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          // Longe do que já foi medido: chega perto pela média e acerta depois que as linhas aparecerem.
          list.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
          setTimeout(() => list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true }), 120);
        }}
        // De ponta-cabeça, o começo do conteúdo é o fim da conversa.
        contentContainerStyle={[styles.content, { paddingTop: bottom + space.sm, paddingBottom: space.md }]}
        scrollIndicatorInsets={{ top: bottom }}
        ListFooterComponent={
          isFetchingNextPage ? (
            <ActivityIndicator color={colors.muted} style={styles.loading} />
          ) : isFetchNextPageError ? (
            <ErrorState compact error={query.error} onRetry={() => void fetchNextPage()} />
          ) : notice && !hasNextPage ? (
            <Notice>{notice}</Notice>
          ) : undefined
        }
      />
      {/* O separador na conversa já diz o mesmo ao leitor de tela. */}
      {!!day && (
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.day, dayStyle]}
        >
          <Chip floating>{day}</Chip>
        </Animated.View>
      )}
      {away && (
        <KeyboardStickyView
          offset={{ closed: 0, opened: keyboardGap }}
          pointerEvents="box-none"
          style={[styles.latest, { bottom: bottom + space.sm }]}
        >
          <Animated.View style={lifted}>
            <LiquidGlass style={styles.round}>
              <IconButton
                icon="angle-down"
                label={
                  fresh
                    ? `Ir para o fim da conversa, ${fresh === 1 ? '1 mensagem nova' : `${fresh} mensagens novas`}`
                    : 'Ir para o fim da conversa'
                }
                onPress={toEnd}
              />
            </LiquidGlass>
            {fresh > 0 && (
              <View pointerEvents="none" style={styles.fresh}>
                <Counter value={fresh} tone="primary" />
              </View>
            )}
          </Animated.View>
        </KeyboardStickyView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { justifyContent: 'center' },
  card: { alignSelf: 'center', maxWidth: 340, marginHorizontal: space.xl },
  content: column,
  turn: { paddingTop: 10 },
  loading: { padding: space.lg },
  day: { position: 'absolute', top: 0, left: 0, right: 0 },
  latest: { position: 'absolute', right: space.md },
  round: { width: size.touch, height: size.touch, borderRadius: size.touch / 2 },
  fresh: { position: 'absolute', top: -8, left: 0, right: 0, alignItems: 'center' },
});
