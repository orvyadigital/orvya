import type { ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Path, SvgXml } from 'react-native-svg';
import { LOGO_PATHS, LOGO_RATIO, LOGO_VIEWBOX, SYMBOL_PATHS, SYMBOL_VIEWBOX } from '@orvya/ui/logo-paths';
import { colors } from '@/theme';

/** Logotipo oficial. A altura segue a largura; o mínimo da marca é 96, e a tela de entrada usa 88 como no web. */
export function Logo({ width = 96, color = colors.primary }: { width?: number; color?: string }) {
  const height = width / LOGO_RATIO;
  return (
    <View
      style={{ width, height }}
      accessible
      accessibilityRole="image"
      accessibilityLabel="Orvya"
      pointerEvents="none"
    >
      <Svg width={width} height={height} viewBox={LOGO_VIEWBOX}>
        {LOGO_PATHS.map((d) => (
          <Path key={d} d={d} fill={color} />
        ))}
      </Svg>
    </View>
  );
}

/** Símbolo (o "o" com o ponto), para o cabeçalho e os espaços pequenos. Mínimo da marca: 16. */
export function LogoSymbol({ size = 28, color = colors.primary }: { size?: number; color?: string }) {
  return (
    <Decoration size={size}>
      <Svg width={size} height={size} viewBox={SYMBOL_VIEWBOX}>
        {SYMBOL_PATHS.map((d) => (
          <Path key={d} d={d} fill={color} />
        ))}
      </Svg>
    </Decoration>
  );
}

/** O mesmo desenho de apps/web/public/google.svg; as cores são da marca do Google, por isso não vêm do tema. */
export const GOOGLE_SVG =
  '<svg viewBox="0 0 18 18"><path fill="#4285F4" d="M17.64 9.205c0-.638-.057-1.252-.164-1.841H9v3.482h4.844a4.142 4.142 0 0 1-1.797 2.718v2.258h2.909c1.702-1.567 2.684-3.875 2.684-6.617Z"/><path fill="#34A853" d="M9 18c2.43 0 4.468-.806 5.956-2.178l-2.909-2.258c-.806.54-1.835.86-3.047.86-2.344 0-4.328-1.584-5.036-3.71H.957v2.332A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.964 10.714A5.41 5.41 0 0 1 3.682 9c0-.595.102-1.174.282-1.714V4.954H.957A9 9 0 0 0 0 9c0 1.452.347 2.826.957 4.046l3.007-2.332Z"/><path fill="#EA4335" d="M9 3.576c1.321 0 2.508.454 3.441 1.346l2.582-2.582C13.463.888 11.425 0 9 0A9 9 0 0 0 .957 4.954l3.007 2.332C4.672 5.16 6.656 3.576 9 3.576Z"/></svg>';

/** Marca do Google, para o botão de entrar com a conta Google. */
export function GoogleMark({ size = 18 }: { size?: number }) {
  return (
    <Decoration size={size}>
      <SvgXml xml={GOOGLE_SVG} width={size} height={size} />
    </Decoration>
  );
}

/** O mesmo desenho de apps/web/public/microsoft.svg, também com as cores da marca. */
export const MICROSOFT_SVG =
  '<svg viewBox="0 0 21 21"><path fill="#F25022" d="M1 1h9v9H1z"/><path fill="#7FBA00" d="M11 1h9v9h-9z"/><path fill="#00A4EF" d="M1 11h9v9H1z"/><path fill="#FFB900" d="M11 11h9v9h-9z"/></svg>';

/** Marca da Microsoft, para a conta conectada no perfil. */
export function MicrosoftMark({ size = 18 }: { size?: number }) {
  return (
    <Decoration size={size}>
      <SvgXml xml={MICROSOFT_SVG} width={size} height={size} />
    </Decoration>
  );
}

/** Desenho que acompanha um texto: fica fora da leitura do VoiceOver e não disputa o toque do botão em volta. */
function Decoration({ size, children }: { size: number; children: ReactNode }) {
  return (
    <View style={{ width: size, height: size }} aria-hidden pointerEvents="none">
      {children}
    </View>
  );
}
