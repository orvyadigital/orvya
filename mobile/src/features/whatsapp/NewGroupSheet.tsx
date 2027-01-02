import { useMutation, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { SelectField } from '@/components/Select';
import { Sheet } from '@/components/Sheet';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { confirmDiscard } from '@/lib/dialogs';
import { ApiError, unconfirmed } from '@/lib/errors';
import { space } from '@/theme';
import { keys } from './api';
import { createGroup, hasGroups, SUBJECT_MAX } from './groups';
import { canSend } from './labels';
import { ChosenPeople, PeoplePicker, usePeopleChoice, type Person } from './PeoplePicker';
import type { ConnectionLite } from './types';

/** Cria um grupo no WhatsApp, em dois passos, como no app dele: quem participa e, depois, o nome. */
export function NewGroupSheet({
  open,
  connections,
  connectionId: preferred,
  people,
  onClose,
  onClosed,
  onOpen,
}: {
  open: boolean;
  connections: ConnectionLite[];
  /** O número da conversa de onde o grupo nasce. */
  connectionId?: string;
  /** Já escolhidas: "Criar grupo com…". */
  people?: Person[];
  onClose: () => void;
  /** Depois que a folha saiu da tela. */
  onClosed?: () => void;
  onOpen: (id: string) => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const usable = connections.filter((connection) => canSend(connection) && hasGroups(connection));
  const [number, setNumber] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [subject, setSubject] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const choice = usePeopleChoice(people);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    // Cada vez começa do zero, com quem a tela já trouxe.
    if (open) {
      choice.reset(people);
      setNaming(false);
      setSubject('');
      setErrors({});
    }
  }
  const connectionId = (usable.find(({ id }) => id === (number ?? preferred)) ?? usable[0])?.id;
  const intent = useRef({ payload: '', key: '' });
  const create = useMutation({
    mutationFn: () => {
      const body = {
        connectionId: connectionId!,
        subject: subject.trim(),
        phones: choice.people.map(({ phone }) => phone),
      };
      // A chave só muda com os dados. Um servidor anterior não a conhece: por isso o aviso pede para conferir a lista.
      const payload = JSON.stringify(body);
      if (intent.current.payload !== payload) intent.current = { payload, key: randomUUID() };
      return createGroup(body, intent.current.key);
    },
    onSuccess: (conversation) => {
      intent.current = { payload: '', key: '' };
      client.setQueryData(keys.detail(conversation.id), conversation);
      void client.invalidateQueries({ queryKey: keys.lists });
      onClose();
      onOpen(conversation.id);
    },
    onError: (failure) => {
      const fields = failure instanceof ApiError ? failure.fieldErrors : {};
      setErrors(fields);
      toast.error(fields.phones ?? fields.connectionId ?? unconfirmed(failure));
    },
  });
  const count = choice.people.length;
  /** Há um nome escrito ou mudou quem participa. Quem a tela já trouxe não conta. */
  const started = !!subject.trim() || count !== (people?.length ?? 0) || !(people ?? []).every(choice.has);
  const dismiss = async () => {
    if (started && !(await confirmDiscard())) return;
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={() => void dismiss()}
      onClosed={onClosed}
      locked={create.isPending}
      tall
      title={naming ? 'Novo grupo' : 'Adicionar membros'}
      footer={
        naming ? (
          <>
            <Button title="Voltar" size="lg" variant="neutral" onPress={() => setNaming(false)} />
            <Button
              title="Criar grupo"
              size="lg"
              style={styles.fill}
              disabled={!connectionId}
              loading={create.isPending}
              onPress={() =>
                subject.trim() ? create.mutate() : setErrors({ subject: 'Dê um nome ao grupo.' })
              }
            />
          </>
        ) : (
          <Button
            title={count ? `Avançar (${count})` : 'Avançar'}
            size="lg"
            style={styles.fill}
            disabled={!count}
            onPress={() => setNaming(true)}
          />
        )
      }
    >
      {naming ? (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
          <TextField
            label="Nome do grupo"
            required
            autoFocus
            value={subject}
            error={errors.subject}
            maxLength={SUBJECT_MAX}
            onChangeText={(text) => {
              setSubject(text);
              setErrors({});
            }}
          />
          {usable.length > 1 && (
            <SelectField
              label="Pelo número"
              required
              value={connectionId ?? null}
              onChange={setNumber}
              error={errors.connectionId}
              options={usable.map(({ id, name, displayPhone }) => ({
                value: id,
                label: [name, displayPhone].filter(Boolean).join(' · '),
              }))}
            />
          )}
          <Text variant="strong" tone="muted">
            {count === 1 ? '1 pessoa' : `${count} pessoas`}
          </Text>
          <ChosenPeople choice={choice} />
        </ScrollView>
      ) : (
        <PeoplePicker choice={choice} active={open} />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  fields: { gap: space.lg, paddingHorizontal: space.lg, paddingBottom: space.md },
});
