import { Stack } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomSpace } from '@/components/BottomSpace';
import { useFloatingRoom, useFloatingScroll } from '@/components/FloatingSpace';
import { IconButton } from '@/components/Button';
import { LiquidGlass } from '@/components/Glass';
import { floatingIcons, HeaderButton } from '@/components/Header';
import { Icon, type IconName } from '@/components/Icon';
import { PressScale } from '@/components/PressScale';
import { Block, Divider, Page, RowLine, useBackdrop } from '@/components/Surface';
import { Text } from '@/components/Text';
import { useRefresh } from '@/lib/lists';
import { goBack } from '@/lib/navigation';
import { colors, column, radius, size, space } from '@/theme';

/*
 * As peças das telas "Dados do contato", "Dados do grupo" e "Dados da mensagem", no arranjo do WhatsApp Business: a barra com o
 * voltar redondo e o "Editar" em pílula, a foto grande no alto, os botões lado a lado e os cartões.
 */

/** O alto da barra, sem a hora. */
const BAR = size.touch + space.sm + 2;
/** Quanto a tela rola até o nome grande passar por baixo da barra. */
const NAME_GONE = 190;

export interface InfoAction {
  title: string;
  /** O nome inteiro, para o leitor de tela. */
  spoken?: string;
  /** No lugar do nome, o ícone num botão redondo na cor da ação: o "+" de criar. */
  icon?: IconName;
  onPress: () => void;
}

/** A tela, com a barra dela. Assim que o nome grande sai de vista, é ele que passa a ser o título. */
export function InfoScreen({
  title,
  name,
  action,
  onRefresh,
  children,
}: {
  title: string;
  /** Quem a tela descreve: o título, depois que o nome grande saiu de vista. */
  name?: string;
  action?: InfoAction;
  onRefresh?: () => Promise<unknown>;
  children: ReactNode;
}) {
  return (
    <Page grouped>
      <Stack.Screen options={{ headerShown: false, title }} />
      <Content title={title} name={name} action={action} onRefresh={onRefresh}>
        {children}
      </Content>
    </Page>
  );
}

function Content({ title, name, action, onRefresh, children }: Parameters<typeof InfoScreen>[0]) {
  const insets = useSafeAreaInsets();
  const bottom = useBottomSpace();
  const room = useFloatingRoom();
  const scrolled = useFloatingScroll();
  const refresh = useRefresh(onRefresh ?? (async () => undefined));
  const [offset, setOffset] = useState<'top' | 'moved' | 'past'>('top');
  return (
    <View style={styles.fill}>
      <View style={[styles.bar, { paddingTop: insets.top, backgroundColor: useBackdrop() }]}>
        <View style={styles.barRow}>
          <View style={styles.side}>
            {floatingIcons([{ icon: 'back', label: 'Voltar', onPress: goBack }])}
          </View>
          <Text
            variant="heading"
            align="center"
            numberOfLines={1}
            accessibilityRole="header"
            maxFontSizeMultiplier={1.2}
            style={styles.barTitle}
          >
            {(offset === 'past' && name) || title}
          </Text>
          <View style={[styles.side, styles.end]}>
            {action && (
              <LiquidGlass tint={action.icon && colors.primary} style={styles.pill}>
                {action.icon ? (
                  <IconButton
                    inverse
                    icon={action.icon}
                    label={action.spoken ?? action.title}
                    onPress={action.onPress}
                  />
                ) : (
                  <HeaderButton
                    title={action.title}
                    accessibilityLabel={action.spoken}
                    onPress={action.onPress}
                  />
                )}
              </LiquidGlass>
            )}
          </View>
        </View>
        {offset !== 'top' && <Divider />}
      </View>
      <ScrollView
        style={styles.fill}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        scrollEventThrottle={32}
        onScroll={(event) => {
          scrolled(event);
          const { y } = event.nativeEvent.contentOffset;
          setOffset(y > NAME_GONE ? 'past' : y > 2 ? 'moved' : 'top');
        }}
        refreshControl={onRefresh && <RefreshControl {...refresh} tintColor={colors.muted} />}
        contentContainerStyle={[styles.content, { paddingBottom: bottom + room + space.xxl }]}
      >
        {children}
      </ScrollView>
    </View>
  );
}

/** A foto grande, o nome e o que vem embaixo dele. */
export function InfoHead({
  photo,
  name,
  detail,
  note,
  onPressName,
  nameLabel,
}: {
  photo: ReactNode;
  name: string;
  detail?: string;
  note?: string;
  /** Muda o nome (num grupo). */
  onPressName?: () => void;
  nameLabel?: string;
}) {
  const title = (
    <Text variant="title" align="center" selectable={!onPressName}>
      {name}
    </Text>
  );
  return (
    <View style={styles.head}>
      {photo}
      {onPressName ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={nameLabel ? `${name}, ${nameLabel}` : name}
          hitSlop={space.sm}
          onPress={onPressName}
          style={({ pressed }) => [styles.name, pressed && styles.faded]}
        >
          <View style={styles.nameText}>{title}</View>
          <Icon name="edit" size="small" color={colors.muted} />
        </Pressable>
      ) : (
        <View style={styles.name}>
          <View style={styles.nameText}>{title}</View>
        </View>
      )}
      {!!detail && (
        <Text variant="input" tone="muted" align="center" selectable>
          {detail}
        </Text>
      )}
      {!!note && (
        <Text variant="small" tone="muted" align="center">
          {note}
        </Text>
      )}
    </View>
  );
}

export interface Tile {
  icon: IconName;
  label: string;
  /** O nome inteiro, para o leitor de tela. */
  spoken?: string;
  onPress: () => void;
  hidden?: boolean;
}

/** Botões lado a lado, com o ícone em cima do nome. */
export function InfoTiles({ items }: { items: Tile[] }) {
  const visible = items.filter(({ hidden }) => !hidden);
  if (!visible.length) return null;
  return (
    <View style={styles.tiles}>
      {visible.map(({ icon, label, spoken, onPress }) => (
        <PressScale
          key={label}
          accessibilityRole="button"
          accessibilityLabel={spoken ?? label}
          onPress={onPress}
          style={styles.tile}
        >
          <Block style={styles.tileFace}>
            <Icon name={icon} color={colors.link} />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              maxFontSizeMultiplier={1.2}
              tone="primary"
            >
              {label}
            </Text>
          </Block>
        </PressScale>
      ))}
    </View>
  );
}

/** Um cartão com o título em cima, no tamanho dos do WhatsApp. */
export function InfoGroup({
  title,
  footer,
  children,
}: {
  title?: string;
  footer?: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.group}>
      {!!title && (
        <Text variant="section" accessibilityRole="header" style={styles.aside}>
          {title}
        </Text>
      )}
      <Block>{children}</Block>
      {!!footer && (
        <Text variant="small" tone="muted" style={styles.aside}>
          {footer}
        </Text>
      )}
    </View>
  );
}

/** Linha só com o texto, na cor da ação ou, na que apaga e na que bloqueia, na de perigo. */
export function ActionRow({
  label,
  danger,
  disabled,
  last,
  onPress,
}: {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  last?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.faded]}
    >
      <Text variant="input" tone={danger ? 'danger' : 'primary'}>
        {label}
      </Text>
      {!last && <RowLine inset={space.xl} end={space.xl} />}
    </Pressable>
  );
}

/** Linha com o ícone num círculo ou a foto de alguém: criar grupo, adicionar membro, cada pessoa de um grupo. */
export function PersonRow({
  icon,
  leading,
  label,
  detail,
  trailing,
  tone,
  disabled,
  last,
  spoken,
  drawn,
  onPress,
}: {
  icon?: IconName;
  leading?: ReactNode;
  label: string;
  detail?: string | null;
  trailing?: ReactNode;
  tone?: 'primary';
  disabled?: boolean;
  last?: boolean;
  spoken?: string;
  /** Dentro de um menu, que já diz de quem é a linha: o leitor de tela não a repete. */
  drawn?: boolean;
  onPress?: () => void;
}) {
  const content = (
    <>
      {leading ?? (
        <View style={styles.circle}>
          <Icon name={icon!} color={tone ? colors.link : colors.action} />
        </View>
      )}
      <View style={styles.personText}>
        <Text variant="input" tone={tone} numberOfLines={1}>
          {label}
        </Text>
        {!!detail && (
          <Text variant="small" tone="muted" numberOfLines={1}>
            {detail}
          </Text>
        )}
      </View>
      {trailing}
      {!last && <RowLine inset={PERSON_TEXT} end={space.lg} />}
    </>
  );
  const said = spoken ?? [label, detail].filter(Boolean).join(', ');
  const quiet = !!trailing || drawn;
  if (!onPress)
    return (
      <View accessible={!quiet} accessibilityLabel={quiet ? undefined : said} style={styles.person}>
        {content}
      </View>
    );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={said}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.person, pressed && styles.pressed, disabled && styles.faded]}
    >
      {content}
    </Pressable>
  );
}

/** Frase no lugar das linhas de um cartão vazio. */
export const Note = ({ children }: { children: string }) => (
  <Text tone="muted" style={styles.note}>
    {children}
  </Text>
);

const CIRCLE = size.control;
const PERSON_TEXT = space.lg + CIRCLE + space.md;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { zIndex: 1 },
  barRow: {
    ...column,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: BAR,
    paddingHorizontal: space.lg,
  },
  // Os dois lados com a mesma largura: o título fica no meio da tela.
  side: { width: 84, alignItems: 'flex-start' },
  end: { alignItems: 'flex-end' },
  barTitle: { flex: 1 },
  pill: { minHeight: size.touch, justifyContent: 'center', borderRadius: size.touch / 2 },
  content: { ...column, gap: space.xl, padding: space.lg, paddingTop: space.md },
  head: { alignItems: 'center', gap: space.xs, paddingTop: space.xl },
  name: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.md, maxWidth: '100%' },
  nameText: { flexShrink: 1 },
  tiles: { flexDirection: 'row', gap: space.sm },
  tile: { flex: 1 },
  tileFace: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs + 2,
    minHeight: 74,
    paddingHorizontal: space.xs,
    borderRadius: radius.card,
  },
  group: { gap: space.sm },
  aside: { paddingHorizontal: space.xl },
  action: { minHeight: 51, justifyContent: 'center', paddingHorizontal: space.xl, paddingVertical: space.md },
  person: {
    minHeight: 57,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  personText: { flex: 1, minWidth: 0 },
  circle: {
    width: CIRCLE,
    height: CIRCLE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: CIRCLE / 2,
    backgroundColor: colors.neutral,
  },
  note: { padding: space.lg },
  pressed: { backgroundColor: colors.pressed },
  faded: { opacity: 0.5 },
});
