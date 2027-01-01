import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { Icon, type IconName } from '@/components/Icon';
import { Block } from '@/components/Surface';
import { Text } from '@/components/Text';
import { colors, space } from '@/theme';
import { changedLines, isCleared } from './changes';
import { cleanNotice, isTechnical } from './cleanText';
import { LabeledRow, labelWidth } from './LabeledRow';
import { openAnswerLink, safeHref } from './links';
import type { Approval, Change } from './types';

/** Ícone pelo que a alteração mexe. */
export function iconOf(tool: string): IconName {
  if (/^(excluir|apagar)_/.test(tool)) return 'trash-alt';
  if (/_(whatsapp|conversa|grupo)$/.test(tool)) return 'whatsapp';
  if (tool.endsWith('_lancamento')) return 'dollar-sign';
  if (tool.endsWith('_publicacao')) return 'bullhorn';
  if (tool.endsWith('_documento')) return 'file-alt';
  if (tool === 'editar_partes') return 'folder';
  if (tool === 'etiquetar') return 'tag';
  if (tool === 'comentar') return 'comments';
  if (tool.endsWith('_processo')) return 'folder';
  if (tool.endsWith('_contato')) return tool.startsWith('criar_') ? 'user-plus' : 'user';
  if (/cobranca|nota_fiscal/.test(tool)) return 'hand-holding-usd';
  return tool.includes('envelope') ? 'file-signature' : 'calendar-check';
}

const ENDINGS = {
  denied: 'Você recusou. Nada foi gravado.',
  skipped: 'Ficou sem confirmação. Nada foi gravado.',
  expired: 'A confirmação expirou. Nada foi gravado.',
};

/** Acima disto, o texto pode passar das linhas à mostra e ganha o "Ver tudo". */
const LONG_TEXT = 160;
const LINES_SHOWN = 6;

/**
 * O valor como vai ser gravado ou enviado: quem autoriza lê exatamente o mesmo texto. Só a conta de cobrança, que o
 * servidor escreve, sai sem o nome do serviço.
 */
export const exactValue = ({ label, after }: Change) =>
  /^conta\b/i.test(label) ? cleanNotice(after ?? '') : (after ?? '');

/** Texto inteiro, com "Ver tudo" quando não cabe nas primeiras linhas. */
function WholeText({ children }: { children: string }) {
  const [open, setOpen] = useState(false);
  const long = children.length > LONG_TEXT || children.split('\n').length > LINES_SHOWN;
  return (
    <View>
      <Text variant="small" numberOfLines={long && !open ? LINES_SHOWN : undefined}>
        {children}
      </Text>
      {long && (
        <Text
          variant="small"
          tone="primary"
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
          suppressHighlighting={false}
          style={styles.more}
        >
          {open ? 'Ver menos' : 'Ver tudo'}
        </Text>
      )}
    </View>
  );
}

/** Valor de uma linha: só o novo, com o que mudou em negrito e azul. */
function NewValue({ change }: { change: Change }) {
  const { before, after } = change;
  if (before === null) return <WholeText>{exactValue(change) || '—'}</WholeText>;
  if (isCleared(after))
    return (
      <Text variant="smallStrong" tone="primary">
        Em branco
      </Text>
    );
  return (
    <View>
      {changedLines(before, exactValue(change)).map((line, index) => (
        <Text key={index} variant="small" tone={line ? 'default' : 'muted'}>
          {line
            ? line.map((piece, n) => (
                <Text
                  key={n}
                  variant={piece.changed ? 'smallStrong' : 'small'}
                  tone={piece.changed ? 'primary' : 'default'}
                >
                  {piece.text}
                </Text>
              ))
            : '…'}
        </Text>
      ))}
    </View>
  );
}

/** O que muda: cada campo com o valor novo. */
export function ChangeRows({ changes }: { changes: Change[] }) {
  const width = labelWidth(changes.map((change) => change.label));
  return changes.map((change, index) => (
    <LabeledRow key={index} label={change.label} width={width}>
      <NewValue change={change} />
    </LabeledRow>
  ));
}

/** Aviso de uma alteração ("Vai para a lixeira…"), em vermelho nas exclusões. */
export const Warning = ({ danger, children }: { danger?: boolean; children: string }) => (
  <View style={styles.note}>
    <Icon
      name="exclamation-triangle"
      size="small"
      color={danger ? colors.alert : colors.muted}
      style={styles.noteIcon}
    />
    <Text variant="small" tone={danger ? 'danger' : 'muted'} style={styles.fill}>
      {cleanNotice(children)}
    </Text>
  </View>
);

/**
 * Alteração que o Orvya IA quer fazer: o que muda, o aviso e os botões. Nada é gravado sem o "Pode fazer"; depois da
 * decisão, o cartão mostra como terminou.
 */
export function ApprovalCard({
  tool,
  approval,
  choice,
  sending,
  disabled,
  onChoose,
}: {
  tool: string;
  approval: Approval;
  /** Escolha já feita, enquanto faltam as outras alterações da mesma resposta. */
  choice: boolean | undefined;
  sending: boolean;
  disabled: boolean;
  /** Ausente para quem não pode responder: o cartão só mostra o pedido. */
  onChoose?: (approved: boolean) => void;
}) {
  const { state, danger, item, changes } = approval;
  const title = cleanNotice(approval.title);
  const asking = state === 'requested';
  return (
    <Block padded style={[styles.card, asking && danger && styles.dangerous]}>
      <View style={styles.head}>
        <Icon
          name={iconOf(tool)}
          size="small"
          color={danger ? colors.alert : colors.muted}
          style={styles.headIcon}
        />
        <Text accessibilityRole="header" style={styles.fill}>
          <Text tone="muted">{title}</Text>
          {!!item && <Text variant="medium">{` · ${item}`}</Text>}
        </Text>
      </View>
      <ChangeRows changes={changes} />
      {asking && !!approval.warning && <Warning danger={danger}>{approval.warning}</Warning>}
      {asking && onChoose && choice === undefined && (
        <View style={styles.buttons}>
          <Button
            title="Não fazer"
            variant="neutral"
            disabled={disabled}
            accessibilityLabel={`Não fazer: ${title}`}
            onPress={() => onChoose(false)}
            style={styles.fill}
          />
          <Button
            title={danger ? 'Pode excluir' : 'Pode fazer'}
            variant={danger ? 'danger' : 'brand'}
            disabled={disabled}
            accessibilityLabel={`${danger ? 'Pode excluir' : 'Pode fazer'}: ${title}`}
            onPress={() => onChoose(true)}
            style={styles.fill}
          />
        </View>
      )}
      {asking && onChoose && choice !== undefined && !sending && (
        <View style={styles.waiting}>
          <Text variant="small" tone="muted" style={styles.waitingText}>
            {`${choice ? 'Vai ser feita' : 'Não vai ser feita'} · responda as outras para seguir.`}
          </Text>
          <Button title="Mudar" variant="neutral" size="sm" onPress={() => onChoose(!choice)} />
        </View>
      )}
      {asking && choice !== undefined && sending && (
        <View style={styles.note}>
          <ActivityIndicator size="small" color={colors.muted} style={styles.spinner} />
          <Text variant="small" tone="muted" style={styles.fill}>
            {choice ? 'Gravando…' : 'Avisando o Orvya IA…'}
          </Text>
        </View>
      )}
      <Ending approval={approval} />
    </Block>
  );
}

/** Como a alteração terminou. */
function Ending({ approval: { state, result, error } }: { approval: Approval }) {
  if (state === 'requested') return null;
  if (state === 'done') {
    const href = safeHref(result?.href);
    const notice = result?.notice;
    return (
      <>
        <View style={styles.done}>
          <Icon name="check-circle" size="small" color={colors.done} style={styles.headIcon} />
          <Text variant="medium" tone="success">
            Feito
          </Text>
          {href && (
            <Text
              tone="primary"
              accessibilityRole="link"
              onPress={() => openAnswerLink(href)}
              suppressHighlighting={false}
              style={styles.open}
            >
              {result?.label ? `Abrir ${result.label}` : 'Abrir'}
            </Text>
          )}
        </View>
        {!!notice && <Warning>{notice}</Warning>}
      </>
    );
  }
  if (state === 'failed')
    return (
      <View style={styles.note}>
        <Icon name="exclamation-circle" size="small" color={colors.alert} style={styles.noteIcon} />
        <Text variant="small" tone="danger" style={styles.fill}>
          {!error || isTechnical(error)
            ? 'Não deu certo. Peça de novo ao Orvya IA.'
            : `Não deu certo: ${cleanNotice(error)}`}
        </Text>
      </View>
    );
  return (
    <View style={styles.note}>
      <Icon name="times-circle" size="small" color={colors.muted} style={styles.noteIcon} />
      <Text variant="small" tone="muted" style={styles.fill}>
        {ENDINGS[state]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  more: { paddingVertical: space.xs },
  fill: { flex: 1 },
  card: { gap: space.sm },
  dangerous: { backgroundColor: colors.dangerSoft },
  head: { flexDirection: 'row', gap: space.sm - 2 },
  headIcon: { marginTop: 2 },
  note: { flexDirection: 'row', gap: space.sm - 2 },
  noteIcon: { marginTop: 1 },
  spinner: { width: 14, height: 14, transform: [{ scale: 0.7 }] },
  buttons: { flexDirection: 'row', gap: space.sm, paddingTop: space.xs },
  waiting: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
  waitingText: { flexShrink: 1 },
  done: { flexDirection: 'row', gap: space.sm - 2, paddingTop: space.xs },
  open: { flexShrink: 1, marginLeft: space.xs },
});
