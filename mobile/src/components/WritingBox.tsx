import { createContext, use, useState, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator,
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

/** O mesmo limite do `Text` do app. */
const FONT_SCALE_MAX = 1.4;
/** Distância dos botões à borda da caixa. */
const INSET = 10;
/** A pílula dos comentários e a caixa do Orvya IA, com os cantos e o botão de enviar da marca dele. */
const SHAPES = {
  pill: { side: 36, corner: 28, button: 18 },
  brand: { side: 40, corner: 20, button: radius.control },
} as const;
type Shape = keyof typeof SHAPES;
const ShapeContext = createContext<Shape>('pill');
const LINE = typography.input.lineHeight;
/** Daqui para cima, com a letra no tamanho normal, o texto já tem a segunda linha. */
const SECOND_LINE = LINE * 1.8;

/** Altura da caixa vazia: uma linha só. */
const heightOf = (shape: Shape) => SHAPES[shape].side + INSET * 2;
export const BRAND_BOX_HEIGHT = heightOf('brand');

/**
 * Caixa de escrever, como a do app do Claude: uma peça de vidro de uma linha, com um botão em cada ponta. O texto
 * fica entre os botões enquanto cabe numa linha. Quando passa dela, ou há algo em cima, ele sobe e ganha a largura toda; a caixa
 * só volta a uma linha ao esvaziar, para não pular enquanto a pessoa escreve.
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
}) {
  const { height, fontScale } = useWindowDimensions();
  const scale = Math.min(fontScale, FONT_SCALE_MAX);
  const [textHeight, setTextHeight] = useState(0);
  const [wrapped, setWrapped] = useState(false);
  if (!wrapped && value && textHeight > SECOND_LINE * scale) setWrapped(true);
  if (wrapped && !value) setWrapped(false);
  const roomy = wrapped || !!above || !!middle;
  const { side, corner } = SHAPES[shape];
  return (
    <Glass onLayout={onLayout} style={[styles.box, { minHeight: heightOf(shape), borderRadius: corner }]}>
      {above}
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
            ? [styles.above, { marginBottom: INSET + side + space.xs }]
            : [
                styles.between,
                { marginHorizontal: INSET + side + space.md, paddingVertical: (side - LINE) / 2 },
              ],
          // Cresce com o texto até umas seis linhas, e depois rola.
          { maxHeight: Math.min(150, height * 0.2) * scale },
        ]}
      />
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
 * Botão da caixa, redondo ou, na do Orvya IA, de cantos redondos: cinza ou, com `strong`, preto, o de enviar. No do
 * Orvya IA, o preto fica mais claro quando não há o que mandar.
 */
export function RoundAction({
  label,
  strong,
  disabled,
  loading,
  menu,
  onPress,
  children,
}: {
  /** Nome da ação, lido pelo VoiceOver. */
  label: string;
  strong?: boolean;
  disabled?: boolean;
  loading?: boolean;
  /** Abre este menu do iPhone, no lugar de `onPress`. */
  menu?: MenuContent;
  onPress?: () => void;
  children: ReactNode;
}) {
  const off = !!(disabled || loading);
  const shape = use(ShapeContext);
  const { side, button } = SHAPES[shape];
  const slop = (size.touch - side) / 2;
  const brand = shape === 'brand';
  const look = [
    styles.round,
    { width: side, height: side, borderRadius: button },
    strong ? (brand ? styles.brand : styles.strong) : styles.quiet,
    brand && strong && off && styles.disabled,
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
  above: {
    paddingHorizontal: space.lg + 2,
    paddingTop: space.lg,
    paddingBottom: space.xs,
  },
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
  middle: { flex: 1, flexDirection: 'row' },
  round: { alignItems: 'center', justifyContent: 'center', borderCurve: 'continuous' },
  quiet: { backgroundColor: colors.neutral },
  strong: { backgroundColor: colors.strong },
  brand: { backgroundColor: colors.iaInk },
  disabled: { opacity: 0.5 },
});
