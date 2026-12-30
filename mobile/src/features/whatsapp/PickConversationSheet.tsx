import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, SectionList, StyleSheet } from 'react-native';
import { SearchField } from '@/components/Field';
import { OptionRow, SelectField } from '@/components/Select';
import { Sheet } from '@/components/Sheet';
import { ErrorState } from '@/components/States';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { KindIcon } from '@/features/contatos/KindIcon';
import { useContacts } from '@/features/contatos/queries';
import { NO_FILTERS } from '@/features/contatos/filters';
import type { ContactListItem } from '@/features/contatos/types';
import { whatsAppNumber } from '@/features/mensagens/whatsapp';
import { ApiError } from '@/lib/errors';
import { colors, space } from '@/theme';
import { useConversations } from './api';
import { ContactAvatar } from './ContactAvatar';
import { canSend } from './labels';
import { startConversation } from './NewConversationSheet';
import type { Conversation, Summary } from './types';

export interface Picking {
  title: string;
  /** Por que a pessoa precisa escolher. */
  note?: string;
  /** Pesquisa já preenchida. */
  search?: string;
}

/** Uma linha da folha: a conversa que já existe ou o número de um contato que ainda não tem conversa. */
type Destination =
  { id: string; conversation: Conversation } | { id: string; contact: ContactListItem; phone: string };

/**
 * Escolhe a conversa que recebe um texto pronto: as recentes e, na pesquisa, também os contatos que ainda não têm conversa.
 * Nada é enviado aqui.
 */
export function PickConversationSheet({
  picking,
  summary,
  onClose,
  onPick,
}: {
  /** Vazio: folha fechada. */
  picking: Picking | null;
  summary: Summary;
  onClose: () => void;
  onPick: (conversation: Conversation) => void;
}) {
  // O texto do alto continua o mesmo enquanto a folha desce.
  const [shown, setShown] = useState(picking);
  const [q, setQ] = useState('');
  if (picking && picking !== shown) {
    setShown(picking);
    setQ(picking.search ?? '');
  }
  const open = !!picking;
  const toast = useToast();
  const usable = summary.connections.filter(canSend);
  const [chosen, setChosen] = useState<string | null>(null);
  const connectionId = (usable.find(({ id }) => id === chosen) ?? usable[0])?.id;
  const conversations = useConversations({ box: 'ANY', q: q || undefined }, open);
  const contacts = useContacts({ ...NO_FILTERS, q }, open && !!q);

  const known = conversations.items.filter(
    (one) => !one.blocked && usable.some(({ id }) => id === one.connectionId),
  );
  const people = (q ? contacts.items : [])
    .filter((contact) => !known.some((one) => one.contact?.id === contact.id))
    .flatMap((contact) =>
      contact.phones
        .filter(({ type, number }) => type !== 'FAX' && whatsAppNumber(number))
        .map(({ number }) => ({ id: `${contact.id}:${number}`, contact, phone: number })),
    );
  const sections: { title: string; data: Destination[] }[] = [
    {
      title: q ? 'Conversas' : 'Conversas recentes',
      data: known.map((conversation) => ({ id: conversation.id, conversation })),
    },
    { title: 'Contatos', data: people },
  ].filter(({ data }) => data.length > 0);

  const start = useMutation({
    mutationFn: ({ contact, phone }: { contact: ContactListItem; phone: string }) =>
      startConversation({ connectionId: connectionId!, phone, contactId: contact.id }),
    onSuccess: onPick,
    onError: (error) => void toast.error((error instanceof ApiError && error.fieldErrors.phone) || error),
  });
  const failed = [conversations.query, ...(q ? [contacts.query] : [])].find(
    ({ error, data }) => error && !data,
  );
  const loading = conversations.query.isPending || (!!q && contacts.query.isPending);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      locked={start.isPending}
      tall
      title={shown?.title ?? ''}
      description={shown?.note}
    >
      <SearchField value={q} onSearch={setQ} label="Pesquisar conversa ou contato" style={styles.search} />
      <SectionList
        sections={sections}
        keyExtractor={({ id }) => id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        stickySectionHeadersEnabled={false}
        onEndReached={conversations.loadMore}
        onEndReachedThreshold={0.6}
        renderSectionHeader={({ section }) => (
          <>
            <Text variant="strong" tone="muted" accessibilityRole="header" style={styles.group}>
              {section.title}
            </Text>
            {section.title === 'Contatos' && usable.length > 1 && (
              <SelectField
                label="Pelo número"
                required
                value={connectionId ?? null}
                onChange={setChosen}
                options={usable.map(({ id, name, displayPhone }) => ({
                  value: id,
                  label: [name, displayPhone].filter(Boolean).join(' · '),
                }))}
                style={styles.number}
              />
            )}
          </>
        )}
        renderItem={({ item, index, section }) => {
          const last = index === section.data.length - 1;
          if ('contact' in item)
            return (
              <OptionRow
                last={last}
                label={item.contact.name}
                description={item.phone}
                leading={<KindIcon kind={item.contact.kind} />}
                disabled={start.isPending}
                onPress={() => start.mutate(item)}
              />
            );
          const { conversation } = item;
          const number = usable.length > 1 && usable.find(({ id }) => id === conversation.connectionId)?.name;
          return (
            <OptionRow
              last={last}
              label={conversation.name}
              description={
                [conversation.phone !== conversation.name && conversation.phone, number]
                  .filter(Boolean)
                  .join(' · ') || undefined
              }
              leading={<ContactAvatar conversation={conversation} size={40} />}
              disabled={start.isPending}
              onPress={() => onPick(conversation)}
            />
          );
        }}
        ListEmptyComponent={
          failed ? (
            <ErrorState compact error={failed.error} onRetry={() => void failed.refetch()} />
          ) : loading ? (
            <ActivityIndicator color={colors.muted} style={styles.message} />
          ) : (
            <Text tone="muted" align="center" style={styles.message}>
              {q ? 'Nada encontrado' : 'Nenhuma conversa ainda. Pesquise um contato.'}
            </Text>
          )
        }
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  search: { marginHorizontal: space.lg, marginBottom: space.sm },
  group: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xs },
  number: { marginHorizontal: space.lg, marginBottom: space.sm },
  message: { padding: space.xl },
});
