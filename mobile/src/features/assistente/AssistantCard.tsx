import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, ButtonRow } from '@/components/Button';
import { Card } from '@/components/Card';
import { Banner } from '@/components/States';
import { Text } from '@/components/Text';
import { space } from '@/theme';
import { cleanAssistantText } from './cleanText';
import { assistantError } from './errors';
import { openAssistant, type Subject } from './open';
import { Working } from './Working';
import { useAssistant, type AssistantFeature } from './status';

/**
 * Bloco do Orvya IA nas telas dos registros: o ícone e o nome, o conteúdo, as ações e, quando há um texto gerado, o aviso de
 * que ele precisa ser conferido.
 */
export function AssistantCard({
  children,
  actions,
  notes = [],
  generated,
}: {
  children?: ReactNode;
  /** Botões embaixo do conteúdo. */
  actions?: ReactNode;
  /** Observações do servidor sobre a resposta, em letras pequenas. */
  notes?: string[];
  /** Há um texto do Orvya IA: mostra "Gerado pelo Orvya IA. Confira antes de usar.", ou o aviso informado. */
  generated?: boolean | string;
}) {
  return (
    <Card title="Orvya IA" icon="assistant">
      <View style={styles.body}>
        {children}
        {actions && <ButtonRow>{actions}</ButtonRow>}
        {(notes.length > 0 || !!generated) && (
          <View style={styles.footer}>
            {notes.map((note, index) => (
              <Text key={index} variant="small" tone="muted">
                {cleanAssistantText(note)}
              </Text>
            ))}
            {!!generated && (
              <Text variant="small" tone="muted">
                {generated === true ? 'Gerado pelo Orvya IA. Confira antes de usar.' : generated}
              </Text>
            )}
          </View>
        )}
      </View>
    </Card>
  );
}

/**
 * Pedido ao Orvya IA antes de haver um resultado: o botão e, embaixo, o que ele faz, o andamento, o erro ou o motivo de
 * não dar para usar agora.
 */
export function AssistantRequest({
  feature,
  label,
  hint,
  working,
  running,
  error,
  onPress,
}: {
  feature: AssistantFeature;
  label: string;
  hint: string;
  /** O que ele está fazendo, enquanto a resposta não chega. */
  working: string;
  running: boolean;
  error?: unknown;
  onPress: () => void;
}) {
  const { usable, reason } = useAssistant();
  const ready = usable(feature);
  return (
    <>
      {!!error && !running && <Banner tone="danger">{assistantError(error)}</Banner>}
      <Button
        title={label}
        variant="brand"
        size="sm"
        loading={running}
        disabled={!ready}
        accessibilityHint={ready ? undefined : (reason ?? undefined)}
        onPress={onPress}
        style={styles.request}
      />
      {running ? <Working>{working}</Working> : <Text tone="muted">{ready ? hint : (reason ?? hint)}</Text>}
    </>
  );
}

/** Título em destaque e os itens embaixo, com marcador. Sem itens, não ocupa espaço. */
export function AssistantList({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <View style={styles.list}>
      <Text variant="strong">{title}</Text>
      {items.map((item, index) => (
        <View key={index} style={styles.item}>
          <Text accessible={false}>•</Text>
          <Text style={styles.itemText}>{cleanAssistantText(item)}</Text>
        </View>
      ))}
    </View>
  );
}

/** "Conversar sobre este processo": conversa nova com o registro citado. Some quando o chat está desligado. */
export function AssistantChatLink({ children, about }: { children: string; about: Subject }) {
  if (!useAssistant().visible('copilot')) return null;
  return (
    <Button
      title={children}
      variant="neutral"
      size="sm"
      icon="comment-dot"
      onPress={() => openAssistant(about)}
      style={styles.link}
    />
  );
}

const styles = StyleSheet.create({
  body: { gap: space.md },
  footer: { gap: 2 },
  request: { alignSelf: 'flex-start' },
  list: { gap: space.xs },
  item: { flexDirection: 'row', gap: space.sm, paddingLeft: space.xs },
  itemText: { flex: 1 },
  link: { alignSelf: 'flex-start' },
});
