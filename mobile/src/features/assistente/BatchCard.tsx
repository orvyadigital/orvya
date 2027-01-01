import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Chevron } from '@/components/Chevron';
import { Icon, type IconName } from '@/components/Icon';
import { Block, Divider } from '@/components/Surface';
import { Text } from '@/components/Text';
import { haptics } from '@/lib/haptics';
import { colors, size, space, type Color } from '@/theme';
import { ChangeRows, exactValue, iconOf, Warning } from './ApprovalCard';
import { cleanNotice, isTechnical } from './cleanText';
import { openAnswerLink, safeHref } from './links';
import type { ApprovalItem } from './message';
import type { ApprovalState } from './types';

type EndState = Exclude<ApprovalState, 'requested'>;
const ENDINGS: Record<EndState, { icon: IconName; color: Color; label: string }> = {
  done: { icon: 'check-circle', color: colors.done, label: 'Feita' },
  failed: { icon: 'exclamation-circle', color: colors.alert, label: 'Não deu certo' },
  denied: { icon: 'times-circle', color: colors.muted, label: 'Recusada' },
  skipped: { icon: 'times-circle', color: colors.muted, label: 'Não foi feita' },
  expired: { icon: 'times-circle', color: colors.muted, label: 'Expirou' },
};

/** Linhas à mostra antes de "Mostrar todas": o bloco de cem itens não pode empurrar os botões para longe. */
const SHOWN = 6;

/** Resumo do bloco terminado: "2 de 3 feitas · 1 com erro". */
export function batchEnding(states: ApprovalState[]): string {
  const count = (state: ApprovalState) => states.filter((other) => other === state).length;
  const done = count('done');
  const failed = count('failed');
  if (!done && !failed) return 'Nada foi gravado.';
  const untouched = states.length - done - failed - count('requested');
  return [
    done === states.length ? 'Tudo feito' : `${done} de ${states.length} feitas`,
    failed > 0 && `${failed} com erro`,
    untouched > 0 && `${untouched} sem gravar`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Várias alterações pedidas juntas, num bloco só: a pessoa confere a lista, desmarca o que não quer e autoriza tudo de uma
 * vez. Enquanto grava, cada linha mostra como terminou.
 */
export function BatchCard({
  items,
  saving,
  disabled,
  onDecide,
}: {
  items: ApprovalItem[];
  /** As decisões já foram, e o servidor grava uma a uma. */
  saving: boolean;
  disabled: boolean;
  /** Ausente para quem não pode responder: o bloco só mostra o pedido. */
  onDecide?: (choices: Record<string, boolean>) => void;
}) {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  const total = items.length;
  const pending = items.filter(({ approval }) => approval.state === 'requested');
  const chosen = pending.filter(({ approval }) => !off.has(approval.callId ?? ''));
  const danger = items.some(({ approval }) => approval.danger);
  const verb = items.every(({ approval }) => approval.danger) ? 'Excluir' : 'Autorizar';
  const first = items[0].approval.title;
  const sameTitle = items.every(({ approval }) => approval.title === first);
  const warnings = [
    ...new Set(pending.flatMap(({ approval }) => (approval.warning ? [approval.warning] : []))),
  ];
  const states = items.map(({ approval }) => approval.state);
  const visible = all ? items : items.slice(0, SHOWN);

  const answer = (approve: boolean) =>
    onDecide?.(
      Object.fromEntries(
        pending.flatMap(({ approval: { callId } }) =>
          callId ? [[callId, approve && !off.has(callId)] as const] : [],
        ),
      ),
    );
  const toggle = (id: string) => {
    haptics.selection();
    setOff((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  return (
    <Block padded style={[styles.card, pending.length > 0 && danger && styles.dangerous]}>
      <View style={styles.head}>
        <Icon
          name={sameTitle ? iconOf(items[0].name) : 'check-square'}
          size="small"
          color={danger ? colors.alert : colors.muted}
          style={styles.headIcon}
        />
        <Text accessibilityRole="header" style={styles.fill}>
          {sameTitle && <Text tone="muted">{`${cleanNotice(first)} · `}</Text>}
          <Text variant="medium">{`${total} ${sameTitle ? 'itens' : 'alterações'}`}</Text>
        </Text>
      </View>
      <View>
        {visible.map((item, index) => {
          const id = item.approval.callId ?? '';
          return (
            <View key={id || index}>
              {index > 0 && <Divider />}
              <BatchRow
                item={item}
                showTitle={!sameTitle}
                checked={!off.has(id)}
                disabled={disabled || !onDecide}
                saving={saving}
                onToggle={() => toggle(id)}
              />
            </View>
          );
        })}
      </View>
      {total > SHOWN && (
        <Button
          title={all ? 'Mostrar menos' : `Mostrar todas (${total})`}
          variant="neutral"
          size="sm"
          hug
          onPress={() => setAll(!all)}
        />
      )}
      {warnings.length > 3 ? (
        <Warning danger={danger}>Há avisos em vários itens: abra os marcados para ler.</Warning>
      ) : (
        warnings.map((warning) => (
          <Warning key={warning} danger={danger}>
            {warning}
          </Warning>
        ))
      )}
      {!pending.length ? (
        <Text
          variant="medium"
          accessibilityLiveRegion="polite"
          tone={states.includes('failed') ? 'danger' : states.includes('done') ? 'success' : 'muted'}
        >
          {batchEnding(states)}
        </Text>
      ) : saving ? (
        <View style={styles.saving}>
          <ActivityIndicator size="small" color={colors.muted} />
          <Text variant="small" tone="muted" accessibilityLiveRegion="polite" style={styles.fill}>
            {`Gravando… ${total - pending.length} de ${total}`}
          </Text>
        </View>
      ) : (
        onDecide && (
          <View style={styles.buttons}>
            <Button
              title={
                chosen.length === pending.length
                  ? `${verb} tudo (${total})`
                  : `${verb} ${chosen.length} de ${total}`
              }
              variant={danger ? 'danger' : 'brand'}
              disabled={disabled || !chosen.length}
              onPress={() => answer(true)}
            />
            <Button
              title="Não fazer nenhuma"
              variant="neutral"
              disabled={disabled}
              onPress={() => answer(false)}
            />
          </View>
        )
      )}
    </Block>
  );
}

/** Uma alteração do bloco: marcada para fazer, o item, o que muda numa linha e, aberta, tudo o que muda. */
function BatchRow({
  item: { name, approval },
  showTitle,
  checked,
  disabled,
  saving,
  onToggle,
}: {
  item: ApprovalItem;
  /** No bloco com alterações de tipos diferentes, cada linha diz qual é a dela. */
  showTitle: boolean;
  checked: boolean;
  disabled: boolean;
  saving: boolean;
  onToggle: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { state, changes, warning, danger, result, error } = approval;
  const title = cleanNotice(approval.title);
  const label = approval.item || title;
  const end = state === 'requested' ? null : ENDINGS[state];
  const brief = changes.map((change) => `${change.label}: ${exactValue(change) || 'Em branco'}`).join(' · ');
  const href = state === 'done' ? safeHref(result?.href) : null;
  return (
    <View style={styles.row}>
      {end ? (
        <View style={styles.mark}>
          <Icon name={end.icon} color={end.color} label={end.label} />
        </View>
      ) : saving && checked ? (
        <View style={styles.mark}>
          <ActivityIndicator size="small" color={colors.muted} />
        </View>
      ) : (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel={`Fazer: ${title}, ${label}`}
          accessibilityState={{ checked, disabled }}
          disabled={disabled}
          onPress={onToggle}
          style={styles.mark}
        >
          <Icon name={checked ? 'check-square' : 'square'} color={checked ? colors.link : colors.muted} />
        </Pressable>
      )}
      <View style={styles.fill}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityHint={open ? undefined : 'Mostra tudo o que muda'}
          onPress={() => setOpen(!open)}
          style={styles.open}
        >
          <View style={styles.fill}>
            {showTitle && (
              <View style={styles.kind}>
                <Icon name={iconOf(name)} size="small" color={danger ? colors.alert : colors.muted} />
                <Text variant="small" tone="muted" numberOfLines={1} style={styles.fill}>
                  {title}
                </Text>
              </View>
            )}
            <Text variant="medium" tone={checked || end ? 'default' : 'muted'} numberOfLines={open ? 4 : 1}>
              {label}
            </Text>
            {!open && !!brief && (
              <Text variant="small" tone="muted" numberOfLines={1}>
                {brief}
              </Text>
            )}
          </View>
          {!!warning && !end && (
            <Icon
              name="exclamation-triangle"
              size="small"
              color={danger ? colors.alert : colors.muted}
              label="Tem aviso"
            />
          )}
          <Chevron open={open} />
        </Pressable>
        {open && (
          <View style={styles.details}>
            <ChangeRows changes={changes} />
            {!!warning && !end && <Warning danger={danger}>{warning}</Warning>}
          </View>
        )}
        {state === 'failed' && (
          <Text variant="small" tone="danger" style={styles.after}>
            {!error || isTechnical(error) ? 'Não deu certo. Peça de novo ao Orvya IA.' : cleanNotice(error)}
          </Text>
        )}
        {state === 'done' && !!result?.notice && <Warning>{result.notice}</Warning>}
        {open && href && (
          <Text
            tone="primary"
            accessibilityRole="link"
            onPress={() => openAnswerLink(href)}
            style={styles.after}
          >
            {result?.label ? `Abrir ${result.label}` : 'Abrir'}
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  card: { gap: space.sm },
  dangerous: { backgroundColor: colors.dangerSoft },
  head: { flexDirection: 'row', gap: space.sm - 2 },
  headIcon: { marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  // Encostada à esquerda pelo desenho, e não pela área de toque.
  mark: {
    width: 36,
    minHeight: size.touch,
    marginLeft: -space.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  open: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: size.touch,
    paddingVertical: space.xs,
  },
  kind: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  details: { gap: space.sm, paddingBottom: space.sm },
  after: { paddingBottom: space.sm },
  saving: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  buttons: { gap: space.sm, paddingTop: space.xs },
});
