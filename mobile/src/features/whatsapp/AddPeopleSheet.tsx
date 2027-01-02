import { useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet } from 'react-native';
import { Button } from '@/components/Button';
import { SearchField } from '@/components/Field';
import { ListFooter } from '@/components/Screen';
import { OptionRow } from '@/components/Select';
import { Sheet } from '@/components/Sheet';
import { ErrorState } from '@/components/States';
import { Text } from '@/components/Text';
import { useScreenful } from '@/lib/lists';
import { colors, space } from '@/theme';
import { useConversations } from './api';
import { ContactAvatar } from './ContactAvatar';
import { membersLabel, useAddPeople, type Group } from './groups';
import { PeoplePicker, usePeopleChoice } from './PeoplePicker';

/** Põe pessoas num grupo que já existe. Quem não pôde entrar aparece num aviso, com o motivo. */
export function AddPeopleSheet({
  open,
  id,
  group,
  onClose,
}: {
  open: boolean;
  id: string;
  group: Group;
  onClose: () => void;
}) {
  const choice = usePeopleChoice();
  const add = useAddPeople();
  const inside = new Set(group.participants.flatMap(({ number }) => (number ? [number] : [])));
  return (
    <Sheet
      open={open}
      onClose={onClose}
      unsaved={choice.people.length > 0}
      onClosed={() => choice.reset()}
      locked={add.isPending}
      tall
      title="Adicionar membros"
      footer={
        <Button
          title={choice.people.length ? `Adicionar (${choice.people.length})` : 'Adicionar'}
          size="lg"
          style={styles.fill}
          disabled={!choice.people.length}
          loading={add.isPending}
          onPress={() =>
            add.mutate({ id, phones: choice.people.map(({ phone }) => phone) }, { onSuccess: onClose })
          }
        />
      }
    >
      <PeoplePicker choice={choice} active={open} inside={inside} />
    </Sheet>
  );
}

/** Escolhe em qual grupo do escritório uma pessoa entra. */
export function PickGroupSheet({
  open,
  phone,
  name,
  onClose,
}: {
  open: boolean;
  phone: string;
  name: string;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const groups = useConversations({ box: 'GROUPS', q: q || undefined }, open);
  const add = useAddPeople();
  const { query } = groups;
  const inside = groups.items.filter(({ group }) => group && !group.left);
  const looking = useScreenful(groups, inside.length);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      onClosed={() => setQ('')}
      locked={add.isPending}
      tall
      title="Adicionar ao grupo"
      description={name}
    >
      <SearchField value={q} onSearch={setQ} label="Pesquisar grupo" style={styles.search} />
      <FlatList
        data={inside}
        keyExtractor={({ id }) => id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={groups.loadMore}
        onEndReachedThreshold={0.6}
        renderItem={({ item, index }) => (
          <OptionRow
            last={index === inside.length - 1}
            label={item.name}
            description={item.group && membersLabel(item.group.size)}
            leading={<ContactAvatar conversation={item} size={40} />}
            disabled={add.isPending}
            onPress={() => add.mutate({ id: item.id, phones: [phone] }, { onSuccess: onClose })}
          />
        )}
        ListFooterComponent={<ListFooter query={query} visible={inside.length > 0} />}
        ListEmptyComponent={
          query.error ? (
            <ErrorState
              compact
              error={query.error}
              onRetry={() => void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())}
            />
          ) : looking ? (
            <ActivityIndicator color={colors.muted} style={styles.message} />
          ) : (
            <Text tone="muted" align="center" style={styles.message}>
              {query.hasNextPage
                ? 'Ainda não apareceu nenhum grupo de que o escritório participe. Pesquise pelo nome.'
                : q
                  ? 'Nenhum grupo encontrado'
                  : 'O escritório ainda não está em nenhum grupo.'}
            </Text>
          )
        }
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  search: { marginHorizontal: space.lg, marginBottom: space.sm },
  message: { padding: space.xl },
});
