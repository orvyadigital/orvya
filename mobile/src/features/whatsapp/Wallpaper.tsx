import { memo } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors, useShade } from '@/theme';
import { DOODLES, DOODLES_SIDE } from './doodles.generated';

/**
 * O fundo da conversa, como o do WhatsApp: ícones do Orvya em traço fino, quase da cor da tela. Fica parado enquanto as
 * mensagens rolam. Cada quadro é um desenho inteiro, no lugar de uma estampa de SVG, que o iPhone encaixa pela base da tela.
 */
export const Wallpaper = memo(function Wallpaper() {
  const { width, height } = useWindowDimensions();
  const shade = useShade();
  const columns = Math.ceil(width / DOODLES_SIDE);
  const rows = Math.ceil(height / DOODLES_SIDE);
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <Svg width={width} height={height}>
        {Array.from({ length: columns * rows }, (_, index) => (
          <Path
            key={index}
            d={DOODLES}
            transform={`translate(${(index % columns) * DOODLES_SIDE} ${Math.floor(index / columns) * DOODLES_SIDE})`}
            fill="none"
            stroke={shade(colors.neutral)}
            strokeWidth={1.4}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
      </Svg>
    </View>
  );
});
