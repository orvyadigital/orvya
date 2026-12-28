import { router, type Href } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Icon } from '@/components/Icon';
import { Menu, type MenuContent } from '@/components/Menu';
import { PressScale } from '@/components/PressScale';
import { RowLine } from '@/components/Surface';
import { Text } from '@/components/Text';
import { haptics } from '@/lib/haptics';
import { colors, radius, size, space } from '@/theme';
import { motion } from '@/theme/motion';
import { PHOTO, PHOTO_GAP } from './ConversationRow';

/** O alto da lista de conversas, na ordem do WhatsApp: o título grande, a pesquisa, os filtros e as arquivadas. */

/** O título grande do iPhone, que rola com a lista. */
export const LargeTitle = ({ children }: { children: string }) => (
  <Text variant="greeting" accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.title}>
    {children}
  </Text>
);

/** O mesmo título no meio da barra: só aparece depois que o grande passou por baixo dela. */
export function SmallTitle({ shown, children }: { shown: boolean; children: string }) {
  const opacity = useSharedValue(shown ? 1 : 0);
  useEffect(() => {
    opacity.set(withSpring(shown ? 1 : 0, motion.slide));
  }, [shown, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View aria-hidden style={style}>
      <Text variant="heading" maxFontSizeMultiplier={1.3}>
        {children}
      </Text>
    </Animated.View>
  );
}

export interface Filter {
  value: string;
  label: string;
  /** Quantidade ao lado do nome; zero não aparece. */
  count?: number;
  /** O que o nome não diz, lido depois dele pelo VoiceOver. */
  description?: string;
}

/** Os filtros em pílulas: a escolhida no azul claro, e as outras em cinza. A que está meio escondida vem para o meio. */
export function FilterPills({
  items,
  value,
  onChange,
  number,
}: {
  items: Filter[];
  value: string;
  onChange: (value: string) => void;
  /** Escolha do número do escritório, antes das outras, quando ele tem mais de um. */
  number?: { label: string; chosen: boolean; menu: MenuContent };
}) {
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const places = useRef<Partial<Record<string, { x: number; width: number }>>>({});
  const [viewport, setViewport] = useState(0);
  const reveal = (key: string) => {
    const place = places.current[key];
    if (place)
      scroll.current?.scrollTo({ x: Math.max(0, place.x - (viewport - place.width) / 2), animated: true });
  };
  return (
    <ScrollView
      ref={scroll}
      horizontal
      accessibilityRole="tablist"
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      onLayout={({ nativeEvent }) => setViewport(nativeEvent.layout.width)}
      contentContainerStyle={styles.pills}
    >
      {number && (
        <Menu menu={number.menu} slop={SLOP} accessibilityLabel={`Número do escritório: ${number.label}`}>
          <View style={[styles.pill, number.chosen && styles.chosen]}>
            <Text variant="medium" tone="muted" style={number.chosen && styles.chosenText}>
              {number.label}
            </Text>
            <Icon name="angle-down" size="small" color={number.chosen ? colors.primaryText : colors.muted} />
          </View>
        </Menu>
      )}
      {items.map(({ value: own, label, count, description }) => {
        const chosen = own === value;
        return (
          <PressScale
            key={own}
            accessibilityRole="tab"
            accessibilityLabel={[label, description, count].filter(Boolean).join(', ')}
            accessibilityState={{ selected: chosen }}
            hitSlop={{ top: SLOP, bottom: SLOP }}
            onLayout={({ nativeEvent }) => {
              places.current[own] = nativeEvent.layout;
            }}
            onPress={() => {
              if (chosen) return;
              haptics.selection();
              reveal(own);
              onChange(own);
            }}
            style={[styles.pill, chosen && styles.chosen]}
            pressedStyle={!chosen && styles.pressed}
          >
            <Text variant="medium" tone="muted" style={chosen && styles.chosenText}>
              {count ? `${label} ${count.toLocaleString('pt-BR')}` : label}
            </Text>
          </PressScale>
        );
      })}
    </ScrollView>
  );
}

/** A porta das arquivadas, em cima das conversas, com o ícone no meio da coluna das fotos. */
export const ArchivedRow = () => (
  <Pressable
    accessibilityRole="button"
    accessibilityLabel="Conversas arquivadas"
    onPress={() => router.push('/conversas/arquivadas' as Href)}
    style={({ pressed }) => [styles.archived, pressed && styles.archivedPressed]}
  >
    <View style={styles.archivedIcon}>
      <Icon name="archive" color={colors.muted} />
    </View>
    <View style={styles.archivedName}>
      <Text variant="heading" tone="muted" numberOfLines={1}>
        Arquivadas
      </Text>
      <RowLine inset={0} />
    </View>
  </Pressable>
);

const PILL = Platform.OS === 'android' ? size.small + 2 : size.control - 2;
const SLOP = (size.touch - PILL) / 2;

const styles = StyleSheet.create({
  title: { paddingHorizontal: space.lg, paddingTop: space.xs },
  pills: { gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    height: PILL,
    paddingHorizontal: space.md + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.neutral,
  },
  chosen: { backgroundColor: colors.primary100 },
  chosenText: { color: colors.primaryText },
  pressed: { backgroundColor: colors.neutralPressed },
  archived: { flexDirection: 'row', gap: PHOTO_GAP, paddingLeft: space.lg },
  archivedPressed: { backgroundColor: colors.pressed },
  archivedIcon: { width: PHOTO, alignItems: 'center', justifyContent: 'center' },
  archivedName: { flex: 1, minHeight: size.touch + space.xs, justifyContent: 'center' },
});
