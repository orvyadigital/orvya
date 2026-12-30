import { createContext, use, useRef, useState, type ComponentRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputProps,
  type ViewProps,
} from 'react-native';
import { colors, radius, size, space, typography } from '@/theme';
import type { TextInputRef } from './Field';
import { Glass } from './Glass';
import { Menu, type MenuContent } from './Menu';
import { PressScale } from './PressScale';
import { Text } from './Text';

/** O mesmo limite do `Text` do app. */
const FONT_SCALE_MAX = 1.4;
/** Distância dos botões à borda da caixa. */
const INSET = 10;
/** A pílula dos comentários, de uma linha, e a caixa do Orvya IA, um cartão com o texto em cima e os botões embaixo. */
const SHAPES = {
  pill: { side: 36, corner: 28 },
  brand: { side: 36, corner: radius.card },
} as const;
type Shape = keyof typeof SHAPES;
const ShapeContext = createContext<Shape>('pill');
const LINE = typography.input.lineHeight;
/** Daqui para cima, com a letra no tamanho normal, o texto já tem a segunda linha. */
const SECOND_LINE = LINE * 1.8;

/** Respiro do texto quando ele fica acima dos botões. */
const ABOVE = { top: space.lg, bottom: space.xs, gap: space.sm };
/** Altura da caixa vazia: na pílula, uma linha só; no cartão, a do texto e a dos botões. */
const heightOf = (shape: Shape) =>
  SHAPES[shape].side + (shape === 'pill' ? INSET * 2 : INSET + ABOVE.gap + ABOVE.top + ABOVE.bottom + LINE);
export const BRAND_BOX_HEIGHT = heightOf('brand');

/**
 * Caixa de escrever. A `brand`, do Orvya IA, tem a disposição da do app do Claude: um cartão com o texto na largura toda e,
 * embaixo, o "+" de um lado e o microfone e o enviar do outro. Na `pill`, o texto fica entre os botões enquanto cabe numa
 * linha; quando passa dela, ou há algo em cima, ele sobe e ganha a largura toda, e a caixa só volta a uma linha ao esvaziar,
 * para não pular enquanto a pessoa escreve.
 */
export function WritingBox({
  value,
  inputRef,
  above,
  start,
  middle,
  end,
  onLayout,
  shape = 'pill',
  listening,
  ...input
}: Omit<TextInputProps, 'style' | 'multiline' | 'onContentSizeChange' | 'onLayout'> & {
  value: string;
  inputRef?: Ref<TextInputRef>;
  /** Acima do texto: anexos e selos. */
  above?: ReactNode;
  /** `RoundAction` do começo. */
  start: ReactNode;
  /** Entre os dois botões, embaixo do texto. */
  middle?: ReactNode;
  /** `RoundAction` de enviar. */
  end: ReactNode;
  onLayout?: ViewProps['onLayout'];
  shape?: Shape;
  /** A pessoa está falando: no lugar do campo, `value` rola sozinho até a última palavra. */
  listening?: boolean;
}) {
  const { height, fontScale } = useWindowDimensions();
  const scale = Math.min(fontScale, FONT_SCALE_MAX);
  const [textHeight, setTextHeight] = useState(0);
  const [wrapped, setWrapped] = useState(false);
  if (!wrapped && value && textHeight > SECOND_LINE * scale) setWrapped(true);
  if (wrapped && !value) setWrapped(false);
  const roomy = shape === 'brand' || wrapped || !!above || !!middle;
  const { side, corner } = SHAPES[shape];
  const spoken = useRef<ComponentRef<typeof ScrollView>>(null);
  // Cresce com o texto até umas seis linhas, e depois rola.
  const maxHeight = Math.min(150, height * 0.2) * scale;
  const under = INSET + side + ABOVE.gap;
  return (
    <Glass onLayout={onLayout} style={[styles.box, { minHeight: heightOf(shape), borderRadius: corner }]}>
      {above}
      {listening ? (
        <ScrollView
          ref={spoken}
          showsVerticalScrollIndicator={false}
          onContentSizeChange={() => spoken.current?.scrollToEnd({ animated: false })}
          style={[styles.spoken, { maxHeight, marginBottom: under }]}
          contentContainerStyle={styles.above}
        >
          <Text variant="input" tone={value ? 'default' : 'muted'} maxFontSizeMultiplier={FONT_SCALE_MAX}>
            {value || input.placeholder}
          </Text>
        </ScrollView>
      ) : (
        <TextInput
          placeholderTextColor={colors.muted}
          selectionColor={colors.link}
          maxFontSizeMultiplier={FONT_SCALE_MAX}
          {...input}
          ref={inputRef}
          multiline
          value={value}
          onContentSizeChange={({ nativeEvent }) => setTextHeight(nativeEvent.contentSize.height)}
          style={[
            styles.input,
            roomy
              ? [styles.above, { marginBottom: under }]
              : [
                  styles.between,
                  { marginHorizontal: INSET + side + space.md, paddingVertical: (side - LINE) / 2 },
                ],
            { maxHeight },
          ]}
        />
      )}
      <View pointerEvents="box-none" style={[styles.actions, roomy ? styles.under : styles.beside]}>
        <ShapeContext value={shape}>
          {start}
          <View pointerEvents="box-none" style={styles.middle}>
            {middle}
          </View>
          {end}
        </ShapeContext>
      </View>
    </Glass>
  );
}

/**
 * Botão redondo da caixa: cinza; com `strong`, preto, o de enviar; com `plain`, só o ícone. No Orvya IA, o preto fica mais claro
 * quando não há o que mandar.
 */
export function RoundAction({
  label,
  strong,
  plain,
  disabled,
  loading,
  menu,
  onPress,
  children,
}: {
  /** Nome da ação, lido pelo VoiceOver. */
  label: string;
  strong?: boolean;
  plain?: boolean;
  disabled?: boolean;
  loading?: boolean;
  /** Abre este menu do iPhone, no lugar de `onPress`. */
  menu?: MenuContent;
  onPress?: () => void;
  children: ReactNode;
}) {
  const off = !!(disabled || loading);
  const shape = use(ShapeContext);
  const { side } = SHAPES[shape];
  const slop = (size.touch - side) / 2;
  const brand = shape === 'brand';
  const look = [
    styles.round,
    { width: side, height: side, borderRadius: side / 2 },
    strong ? (brand ? styles.brand : styles.strong) : !plain && styles.quiet,
    brand && (strong || plain) && off && styles.disabled,
  ];
  const content = loading ? (
    <ActivityIndicator size="small" color={strong ? colors.onStrong : colors.action} />
  ) : (
    children
  );
  if (menu)
    return (
      <Menu
        menu={menu}
        disabled={off}
        busy={loading}
        slop={slop}
        accessibilityLabel={label}
        style={[look, disabled && styles.disabled]}
      >
        {content}
      </Menu>
    );
  return (
    <PressScale
      to={0.9}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy: !!loading }}
      disabled={off}
      hitSlop={slop}
      onPress={onPress}
      style={look}
    >
      {content}
    </PressScale>
  );
}

const styles = StyleSheet.create({
  box: { borderCurve: 'continuous' },
  input: { ...typography.input, color: colors.text },
  between: { marginVertical: INSET },
  above: { paddingHorizontal: space.lg + 2, paddingTop: ABOVE.top, paddingBottom: ABOVE.bottom },
  spoken: { flexGrow: 0 },
  actions: {
    position: 'absolute',
    left: INSET,
    right: INSET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  beside: { top: 0, bottom: 0 },
  under: { bottom: INSET },
  middle: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  round: { alignItems: 'center', justifyContent: 'center', borderCurve: 'continuous' },
  quiet: { backgroundColor: colors.neutral },
  strong: { backgroundColor: colors.strong },
  brand: { backgroundColor: colors.iaInk },
  disabled: { opacity: 0.5 },
});
