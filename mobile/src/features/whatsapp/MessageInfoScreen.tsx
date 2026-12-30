import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SkeletonRows } from '@/components/Loading';
import { QueryView } from '@/components/States';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { radius, size, space } from '@/theme';
import { keys, useConversation, useMessagesOf } from './api';
import { PersonAvatar } from './ContactAvatar';
import type { Receipt, Receipts } from './groups';
import { InfoGroup, InfoScreen, Note, PersonRow } from './InfoParts';
import { MessageBubble } from './MessageBubble';
import { StatusSign } from './Signs';
import { Wallpaper } from './Wallpaper';

/** Quem leu e quem recebeu uma mensagem que o escritório mandou num grupo. */
export function MessageInfoScreen() {
  const { id, mensagem } = useLocalSearchParams<{ id: string; mensagem: string }>();
  const conversation = useConversation(id).data;
  const { messages } = useMessagesOf(id);
  const message = messages.find((one) => one.id === mensagem);
  const query = useQuery({
    queryKey: [...keys.conversation(id), 'receipts', mensagem],
    queryFn: ({ signal }) =>
      api.get<Receipts>(`/whatsapp/messages/${mensagem}/receipts`, undefined, { signal }),
    enabled: !!mensagem,
  });
  return (
    <InfoScreen title="Dados da mensagem" onRefresh={() => query.refetch()}>
      {message && conversation && (
        <View style={styles.stage}>
          <Wallpaper />
          <View pointerEvents="none" style={styles.message}>
            <MessageBubble
              message={message}
              conversationId={id}
              contact={conversation}
              contactName={conversation.name}
              first
              last
              transcription={false}
              onOpenMedia={() => undefined}
            />
          </View>
        </View>
      )}
      <QueryView query={query} compact loading={<SkeletonRows rows={4} />}>
        {({ read, delivered, pending }) => (
          <>
            <People title="Lida por" status="READ" people={read} />
            {(delivered.length > 0 || pending > 0) && (
              <People title="Entregue a" status="DELIVERED" people={delivered} pending={pending} />
            )}
          </>
        )}
      </QueryView>
    </InfoScreen>
  );
}

function People({
  title,
  status,
  people,
  pending = 0,
}: {
  title: string;
  status: 'READ' | 'DELIVERED';
  people: Receipt[];
  /** Quantas pessoas ainda não receberam. */
  pending?: number;
}) {
  return (
    <InfoGroup
      title={title}
      footer={
        pending
          ? pending === 1
            ? 'Falta 1 pessoa receber.'
            : `Faltam ${pending} pessoas receberem.`
          : undefined
      }
    >
      {people.map(({ id, name, phone, at }, index) => (
        <PersonRow
          key={id}
          leading={<PersonAvatar id={id} name={name} size={size.control} />}
          label={name}
          detail={[phone, dateTime(at)].filter(Boolean).join(' · ')}
          trailing={<StatusSign status={status} height={10} />}
          last={index === people.length - 1}
        />
      ))}
      {!people.length && <Note>Ninguém ainda.</Note>}
    </InfoGroup>
  );
}

const styles = StyleSheet.create({
  stage: { overflow: 'hidden', borderRadius: radius.card, borderCurve: 'continuous' },
  message: { alignItems: 'flex-end', padding: space.lg },
});
