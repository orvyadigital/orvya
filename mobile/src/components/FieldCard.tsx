import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, hairline, size, space } from '@/theme';
import { FieldLookContext } from './fieldLook';
import { Glyph } from './Icon';
import { PressScale } from './PressScale';
import { Block, RowLine } from './Surface';
import { Text } from './Text';

/*
 * As peças da folha de edição do WhatsApp Business: os campos em linhas de um cartão, o menos vermelho ao lado do que se repete,
 * a pílula de adicionar e o cartão de apagar.
 */

/** Um cartão de campos. Cada campo de dentro vira uma linha, com o rótulo ao lado do valor. */
export function FieldCard({ children }: { children: ReactNode }) {
  return (
    <Block style={styles.card}>
      {/* Cada linha traz a divisória embaixo; a da última fica para fora do cartão. */}
      <View style={styles.rows}>
        <FieldLookContext value="row">{children}</FieldLookContext>
      </View>
    </Block>
  );
}

/** Uma linha do cartão que não é um campo: uma caixa de marcar, um subtítulo. */
export const CardRow = ({ children }: { children: ReactNode }) => (
  <View style={styles.row}>
    {children}
    <RowLine inset={space.xl} end={space.xl} />
  </View>
);

/** O tipo e o valor na mesma linha, com um fio entre os dois: "Celular | (11) 90000-0000". */
export const TypedRow = ({ type, children }: { type: ReactNode; children: ReactNode }) => (
  <FieldLookContext value="bare">
    <View style={styles.typed}>
      <View style={styles.type}>{type}</View>
      <View style={styles.rule} />
      {children}
      <RowLine inset={0} end={space.xl} />
    </View>
  </FieldLookContext>
);

/** O que se repete no cartão, com o menos vermelho que o tira. */
export function Removable({
  label,
  onRemove,
  children,
}: {
  label: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <View style={styles.removable}>
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={label}
        to={0.88}
        onPress={onRemove}
        style={styles.minus}
      >
        <View style={[styles.sign, { backgroundColor: colors.alert }]}>
          <View style={styles.dash} />
        </View>
      </PressScale>
      <View style={styles.fields}>{children}</View>
    </View>
  );
}

/** "Adicionar telefone", numa pílula com o mais redondo. */
export function AddCard({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Block style={styles.pill}>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        style={({ pressed }) => [styles.add, pressed && styles.pressed]}
      >
        <View style={[styles.sign, { backgroundColor: colors.primary }]}>
          <Glyph name="plus" size={18} color={colors.inverse} />
        </View>
        <Text variant="input">{label}</Text>
      </Pressable>
    </Block>
  );
}

/** Cartão com uma ação só, em texto. */
export function CardAction({
  label,
  danger,
  disabled,
  onPress,
}: {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Block style={styles.pill}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [styles.action, pressed && styles.pressed, disabled && styles.off]}
      >
        <Text variant="input" tone={danger ? 'danger' : 'primary'}>
          {label}
        </Text>
      </Pressable>
    </Block>
  );
}

const PILL = 46;
const SIGN = 24;

const styles = StyleSheet.create({
  card: { overflow: 'hidden' },
  rows: { marginBottom: -hairline },
  row: {
    minHeight: size.touch,
    justifyContent: 'center',
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
  },
  typed: { flexDirection: 'row', alignItems: 'flex-start', minHeight: size.touch },
  type: { width: '42%' },
  rule: { alignSelf: 'stretch', width: hairline, backgroundColor: colors.border },
  removable: { flexDirection: 'row' },
  minus: { width: size.touch, height: size.touch, alignItems: 'center', justifyContent: 'center' },
  fields: { flex: 1, minWidth: 0 },
  sign: {
    width: SIGN,
    height: SIGN,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: SIGN / 2,
  },
  dash: { width: 12, height: 2, borderRadius: 1, backgroundColor: colors.inverse },
  pill: { overflow: 'hidden', borderRadius: PILL / 2 },
  add: {
    minHeight: PILL,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
  action: {
    minHeight: PILL,
    justifyContent: 'center',
    paddingHorizontal: space.xl,
    paddingVertical: space.sm,
  },
  pressed: { backgroundColor: colors.pressed },
  off: { opacity: 0.5 },
});
