import { useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from '@/components/Icon';
import type { MenuAction } from '@/components/Menu';
import { PressScale } from '@/components/PressScale';
import { Sheet } from '@/components/Sheet';
import { Text } from '@/components/Text';
import { colors, space, type Color } from '@/theme';

/** Uma opção do "+". */
export interface AttachAction extends MenuAction {
  /** O nome embaixo do ícone, quando o do menu é comprido demais para o lugar. */
  short?: string;
  /** Cor do ícone na folha, uma por opção, como no WhatsApp. */
  tint?: Color;
}

const ROUND = 60;

/**
 * O que se pode juntar à conversa, na folha que o "+" abre no iPhone, como no WhatsApp: os ícones em círculos, quatro por linha,
 * com o nome embaixo. No Android, as mesmas opções são um menu.
 */
export function AttachSheet({
  open,
  onClose,
  actions,
}: {
  open: boolean;
  onClose: () => void;
  actions: AttachAction[];
}) {
  /** A escolha só vale depois que a folha saiu da tela: o iPhone não abre outra por cima de uma que está fechando. */
  const chosen = useRef<(() => void) | null>(null);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      onClosed={() => {
        const run = chosen.current;
        chosen.current = null;
        run?.();
      }}
    >
      <View style={styles.grid}>
        {actions
          .filter(({ hidden }) => !hidden)
          .map(({ label, short, tint = colors.link, icon, disabled, onPress }) => (
            <PressScale
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ disabled: !!disabled }}
              disabled={disabled}
              onPress={() => {
                chosen.current = onPress;
                onClose();
              }}
              style={[styles.option, disabled && styles.off]}
            >
              <View style={styles.round}>{icon && <Icon name={icon} size="button" color={tint} />}</View>
              <Text variant="small" align="center" numberOfLines={2} maxFontSizeMultiplier={1.3}>
                {short ?? label}
              </Text>
            </PressScale>
          ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: space.xl,
    paddingHorizontal: space.sm,
    paddingTop: space.sm,
    paddingBottom: space.md,
  },
  option: { width: '25%', alignItems: 'center', gap: space.sm, paddingHorizontal: space.xs },
  round: {
    width: ROUND,
    height: ROUND,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: ROUND / 2,
    backgroundColor: colors.raised,
  },
  off: { opacity: 0.5 },
});
