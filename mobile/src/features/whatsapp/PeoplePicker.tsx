import { useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, StyleSheet } from 'react-native';
import { Chip } from '@/components/Badge';
import { SearchField } from '@/components/Field';
import { ListFooter } from '@/components/Screen';
import { OptionRow } from '@/components/Select';
import { ErrorState } from '@/components/States';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { KindIcon } from '@/features/contatos/KindIcon';
import { phoneType } from '@/features/contatos/labels';
import { useContactBook } from '@/features/contatos/queries';
import type { ContactKind } from '@/features/contatos/types';
import { whatsAppNumber } from '@/features/mensagens/whatsapp';
import { useScreenful } from '@/lib/lists';
import { colors, space } from '@/theme';
import { MAX_PEOPLE } from './groups';

/** Alguém que entra num grupo: um contato do escritório ou só um telefone. */
export interface Person {
  name: string;
  phone: string;
}

const keyOf = ({ phone }: Pick<Person, 'phone'>) => whatsAppNumber(phone) ?? phone;

/** Pessoas escolhidas para um grupo, uma por telefone. */
export function usePeopleChoice(initial: Person[] = []) {
  const toast = useToast();
  const [people, setPeople] = useState(initial);
  const has = (person: Pick<Person, 'phone'>) => people.some((other) => keyOf(other) === keyOf(person));
  return {
    people,
    has,
    reset: (next: Person[] = []) => setPeople(next),
    toggle: (person: Person) => {
      if (has(person)) return setPeople(people.filter((other) => keyOf(other) !== keyOf(person)));
      if (people.length >= MAX_PEOPLE)
        return void toast.warning(`Escolha até ${MAX_PEOPLE} pessoas por vez.`);
      setPeople([...people, person]);
    },
  };
}

type Choice = ReturnType<typeof usePeopleChoice>;

/** As escolhidas, em fichas que saem com um toque. */
export function ChosenPeople({ choice }: { choice: Choice }) {
  if (!choice.people.length) return null;
  return (
    <ScrollView
      horizontal
      accessibilityLabel="Pessoas escolhidas"
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      style={styles.strip}
      contentContainerStyle={styles.chosen}
    >
      {choice.people.map((person) => (
        <Chip key={person.phone} onRemove={() => choice.toggle(person)}>
          {person.name}
        </Chip>
      ))}
    </ScrollView>
  );
}

/** Contatos do escritório com celular e, ao digitar um número, ele mesmo. Uma linha por telefone. */
export function PeoplePicker({
  choice,
  active,
  inside,
}: {
  choice: Choice;
  /** A folha está aberta: só então a lista é buscada. */
  active: boolean;
  /** Dígitos de quem já está no grupo: aparecem sem poder ser escolhidos. */
  inside?: Set<string>;
}) {
  const [q, setQ] = useState('');
  const contacts = useContactBook(q, active);
  const rows: (Person & { id: string; kind: ContactKind; type?: string | null })[] = contacts.items.flatMap(
    ({ id, name, kind, phones }) =>
      phones
        .filter(({ type, number }) => type !== 'FAX' && whatsAppNumber(number))
        .map((phone) => ({
          id: `${id}:${phone.number}`,
          name,
          kind,
          phone: phone.number,
          type: phones.length > 1 ? phoneType(phone) : null,
        })),
  );
  // Só com algarismos e sinais: é um telefone, e não um nome.
  const typed = /^[\d\s()+.-]+$/.test(q) ? whatsAppNumber(q) : null;
  if (typed && !rows.some((row) => keyOf(row) === typed))
    rows.unshift({ id: 'digitado', name: q.trim(), kind: 'PERSON', phone: q.trim() });
  const { query } = contacts;
  const looking = useScreenful(contacts, rows.length);
  return (
    <>
      <ChosenPeople choice={choice} />
      <SearchField value={q} onSearch={setQ} label="Pesquisar nome ou telefone" style={styles.search} />
      <FlatList
        data={rows}
        extraData={choice.people}
        keyExtractor={({ id }) => id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={contacts.loadMore}
        onEndReachedThreshold={0.6}
        renderItem={({ item, index }) => {
          const already = !!inside?.has(keyOf(item));
          const typedOne = item.id === 'digitado';
          return (
            <OptionRow
              last={index === rows.length - 1}
              label={typedOne ? `Usar ${item.name}` : item.name}
              description={
                already
                  ? 'Já está no grupo'
                  : typedOne
                    ? undefined
                    : [item.phone, item.type].filter(Boolean).join(' · ')
              }
              leading={<KindIcon kind={item.kind} />}
              selected={choice.has(item)}
              disabled={already}
              onPress={() => choice.toggle({ name: item.name, phone: item.phone })}
            />
          );
        }}
        ListFooterComponent={<ListFooter query={query} visible={rows.length > 0} />}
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
                ? 'Ainda não apareceu ninguém com celular. Pesquise pelo nome ou digite um número com DDD.'
                : q
                  ? 'Nenhum contato com celular. Digite o número com DDD para usá-lo.'
                  : 'Nenhum contato com celular no cadastro. Digite um número com DDD.'}
            </Text>
          )
        }
      />
    </>
  );
}

const styles = StyleSheet.create({
  strip: { flexGrow: 0 },
  chosen: { gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.md },
  search: { marginHorizontal: space.lg, marginBottom: space.sm },
  message: { padding: space.xl },
});
