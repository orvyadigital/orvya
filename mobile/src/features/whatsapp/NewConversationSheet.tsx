import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { LookupField, SelectField, type LookupItem } from '@/components/Select';
import { MenuGroup, MenuRow } from '@/components/Row';
import { Sheet } from '@/components/Sheet';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { suggest } from '@/features/comum/lookups';
import { useMessageContext } from '@/features/mensagens/queries';
import { api, ApiError } from '@/lib/api';
import { space } from '@/theme';
import { keys } from './api';
import { canSend } from './labels';
import type { ConnectionLite, ConversationDetail } from './types';

export const startConversation = (body: { connectionId: string; phone: string; contactId?: string | null }) =>
  api.post<ConversationDetail>('/whatsapp/conversations', body);

/** O escritório escreve primeiro: escolhe o contato ou digita um telefone. */
export function NewConversationSheet({
  open,
  connections,
  onClose,
  onOpen,
  onGroup,
}: {
  open: boolean;
  connections: ConnectionLite[];
  onClose: () => void;
  onOpen: (id: string) => void;
  /** Começa um grupo. Ausente quando nenhum número do escritório cria grupos. */
  onGroup?: () => void;
}) {
  /** A folha do grupo só sobe depois que esta desce: o iPhone não abre uma por cima da outra. */
  const grouping = useRef(false);
  const client = useQueryClient();
  const toast = useToast();
  const usable = connections.filter(canSend);
  const [number, setNumber] = useState<string | null>(null);
  const [contact, setContact] = useState<LookupItem | null>(null);
  /** `null`: vale o telefone do cadastro do contato. */
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const connectionId = number ?? usable[0]?.id;
  const phones = useMessageContext(contact?.id ?? null).data?.phones ?? [];
  const phone = typed ?? phones.find(({ type }) => type === 'WHATSAPP')?.number ?? phones[0]?.number ?? '';
  const clean = () => {
    if (grouping.current) onGroup?.();
    grouping.current = false;
    setContact(null);
    setTyped(null);
    setError(undefined);
  };
  const start = useMutation({
    mutationFn: () =>
      startConversation({ connectionId: connectionId!, phone: phone.trim(), contactId: contact?.id }),
    onSuccess: (conversation) => {
      client.setQueryData(keys.detail(conversation.id), conversation);
      void client.invalidateQueries({ queryKey: keys.lists });
      onClose();
      onOpen(conversation.id);
    },
    onError: (failure) => {
      if (failure instanceof ApiError) setError(failure.fieldErrors.phone);
      toast.error(failure);
    },
  });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      onClosed={clean}
      locked={start.isPending}
      title="Nova conversa"
      footer={
        <Button
          title="Abrir conversa"
          size="lg"
          style={styles.fill}
          disabled={!connectionId}
          loading={start.isPending}
          onPress={() =>
            phone.replace(/\D/g, '').length >= 10 ? start.mutate() : setError('Informe o celular com DDD.')
          }
        />
      }
    >
      <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
        {onGroup && (
          <MenuGroup>
            <MenuRow
              icon="users"
              label="Novo grupo"
              last
              onPress={() => {
                grouping.current = true;
                onClose();
              }}
            />
          </MenuGroup>
        )}
        {!usable.length && (
          <Text tone="muted">Nenhum número do escritório está pronto para enviar mensagens.</Text>
        )}
        {usable.length > 1 && (
          <SelectField
            label="Pelo número"
            required
            value={connectionId ?? null}
            onChange={setNumber}
            options={usable.map(({ id, name, displayPhone }) => ({
              value: id,
              label: [name, displayPhone].filter(Boolean).join(' · '),
            }))}
          />
        )}
        <LookupField
          label="Contato"
          value={contact}
          onChange={(value) => {
            setContact(value);
            setTyped(null);
            setError(undefined);
          }}
          {...suggest('contact')}
        />
        <TextField
          label="Celular"
          required
          value={phone}
          error={error}
          maxLength={40}
          keyboardType="phone-pad"
          autoComplete="off"
          placeholder="(11) 90000-0000"
          onChangeText={(text) => {
            setTyped(text);
            setError(undefined);
          }}
        />
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  fields: { gap: space.lg, paddingHorizontal: space.lg, paddingBottom: space.md },
});
