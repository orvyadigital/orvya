import { canForward, MEDIA_LABEL, windowOpen } from '@orvya/shared/whatsapp';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { SearchField } from '@/components/Field';
import { OptionRow } from '@/components/Select';
import { Sheet } from '@/components/Sheet';
import { ErrorState } from '@/components/States';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { colors, space } from '@/theme';
import { useConversations } from './api';
import { ContactAvatar } from './ContactAvatar';
import { canSend } from './labels';
import { send } from './outbox';
import type { Conversation, Message, Summary } from './types';

/** Os limites do WhatsApp para o destino; o de mensagens cabe no limite de envios por minuto. */
export const MAX_TARGETS = 5;
export const MAX_FORWARD = 10;

/** Escolhe para quem encaminhar: as conversas recentes, com pesquisa, até cinco por vez. */
export function ForwardSheet({
  open,
  messages,
  summary,
  onClose,
  onSent,
}: {
  open: boolean;
  messages: Message[];
  summary: Summary;
  onClose: () => void;
  /** Com um destino só, a conversa dele abre, como no WhatsApp. */
  onSent: (only: string | null) => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<Conversation[]>([]);
  const { items, query, loadMore } = useConversations({ box: 'ANY', q: q || undefined }, open);

  /** A Meta só entrega mensagem livre a quem escreveu nas últimas 24 horas; por QR Code, não há prazo. */
  const reasonOf = (conversation: Conversation) => {
    const connection = summary.connections.find(({ id }) => id === conversation.connectionId);
    if (!connection || !canSend(connection)) return 'O número do escritório não está enviando';
    if (conversation.blocked) return 'Contato bloqueado';
    if (conversation.group?.left) return 'O número do escritório não está neste grupo';
    if (conversation.group && !conversation.group.canSend) return 'Só administradores enviam mensagens';
    return connection.mode === 'QR' || windowOpen(conversation.windowEndsAt)
      ? null
      : 'Não escreveu nas últimas 24 horas';
  };
  const toggle = (conversation: Conversation) => {
    if (chosen.some(({ id }) => id === conversation.id))
      return setChosen(chosen.filter(({ id }) => id !== conversation.id));
    if (chosen.length >= MAX_TARGETS)
      return void toast.warning(`Encaminhe para até ${MAX_TARGETS} conversas por vez.`);
    setChosen([...chosen, conversation]);
  };
  const forward = () => {
    const sending = chosen.flatMap(({ id }) =>
      messages.filter(canForward).map((message) =>
        send(client, id, {
          kind: 'forward',
          messageId: message.id,
          body: message.type === 'contacts' ? '' : (message.body ?? ''),
          label: message.type === 'contacts' ? (message.body ?? 'Contato') : MEDIA_LABEL[message.type],
        }),
      ),
    );
    void Promise.all(sending).then((done) => {
      if (done.every(Boolean))
        toast.success(done.length > 1 ? 'Mensagens encaminhadas.' : 'Mensagem encaminhada.');
      else toast.error('Nem tudo foi encaminhado. O motivo está na conversa de destino.');
    });
    onSent(chosen.length === 1 ? chosen[0].id : null);
  };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      onClosed={() => {
        setChosen([]);
        setQ('');
      }}
      tall
      title={messages.length > 1 ? 'Encaminhar mensagens' : 'Encaminhar mensagem'}
      footer={
        chosen.length > 0 && (
          <View style={styles.footer}>
            <Text numberOfLines={2} accessibilityLiveRegion="polite" style={styles.fill}>
              {chosen.map(({ name }) => name).join(', ')}
            </Text>
            <Button title="Encaminhar" icon="forward" onPress={forward} />
          </View>
        )
      }
    >
      <SearchField value={q} onSearch={setQ} label="Pesquisar nome ou telefone" style={styles.search} />
      <FlatList
        data={items}
        keyExtractor={({ id }) => id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={loadMore}
        onEndReachedThreshold={0.6}
        renderItem={({ item, index }) => {
          const reason = reasonOf(item);
          return (
            <OptionRow
              last={index === items.length - 1}
              label={item.name}
              description={reason ?? (item.phone !== item.name ? (item.phone ?? undefined) : undefined)}
              leading={<ContactAvatar conversation={item} size={40} />}
              disabled={!!reason}
              selected={chosen.some(({ id }) => id === item.id)}
              onPress={() => toggle(item)}
            />
          );
        }}
        ListEmptyComponent={
          query.error ? (
            <ErrorState compact error={query.error} onRetry={() => void query.refetch()} />
          ) : query.isPending ? (
            <ActivityIndicator color={colors.muted} style={styles.message} />
          ) : (
            <Text tone="muted" align="center" style={styles.message}>
              Nenhuma conversa encontrada
            </Text>
          )
        }
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  footer: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  search: { marginHorizontal: space.lg, marginBottom: space.sm },
  message: { padding: space.xl },
});
