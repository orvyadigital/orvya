import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, IconButton } from '@/components/Button';
import { SkeletonRows } from '@/components/Loading';
import { ListHeader, PagedList, TabHeader } from '@/components/Screen';
import { SelectField } from '@/components/Select';
import { EmptyState } from '@/components/States';
import { Page } from '@/components/Surface';
import { Text } from '@/components/Text';
import { FilterSheet, SearchToolbar } from '@/components/Toolbar';
import { useAddMenu } from '@/features/comum/addActions';
import { TagsFilterField, useTagNames } from '@/features/etiquetas/Tags';
import { ViewTabs } from '@/features/visoes/ViewTabs';
import { usePerms } from '@/lib/auth';
import { plural } from '@/lib/format';
import { useRefetchOnFocus } from '@/lib/lists';
import { space } from '@/theme';
import { ContactRow } from './ContactRow';
import {
  CLIENT_OPTIONS,
  DEFAULT_VIEWS,
  filterLabels,
  filtersOf,
  KIND_OPTIONS,
  NO_FILTERS,
  NO_INTERACTION_OPTIONS,
  NOTIFICATION_OPTIONS,
  NOTIFICATION_TYPE_OPTIONS,
  SORT_OPTIONS,
} from './filters';
import { useContacts } from './queries';

/** Aba Contatos, os clientes e contatos do escritório: visões, pesquisa, filtros e as ações de cada um. */
export function ContactsScreen() {
  const add = useAddMenu(['CONTACT']);
  const overview = usePerms().feature('contactOverview');
  const tagName = useTagNames();
  const [view, setView] = useState('all');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const list = useContacts(filters);
  useRefetchOnFocus(list.query);

  const labels = filterLabels(filters, tagName);
  const filtered = !!filters.q || labels.length > 0;
  const blank = list.first?.totalAll === 0 && !filtered;
  const searching = !list.query.error && (!list.first || list.query.isPlaceholderData);
  const clear = () => {
    setView('all');
    setFilters(NO_FILTERS);
  };
  return (
    <Page tab>
      <TabHeader
        title="Contatos"
        actions={add.available && <IconButton icon="plus" label="Adicionar contato" {...add.button} />}
      />
      <PagedList
        list={list}
        skeleton={<SkeletonRows avatar />}
        header={
          blank ? undefined : (
            <View>
              <ViewTabs
                module="CONTACTS"
                defaults={DEFAULT_VIEWS}
                value={view}
                onOpen={({ id, params }) => {
                  setView(id);
                  setFilters(filtersOf(params));
                }}
              />
              <ListHeader>
                <SearchToolbar
                  term={filters.q}
                  onSearch={(q) => setFilters({ ...filters, q })}
                  searchLabel="Pesquisar contatos"
                  filterCount={labels.length}
                  onFilter={() => setFiltering(true)}
                  applied={labels.map(({ key, label, without }) => ({
                    key,
                    label,
                    onRemove: () => setFilters({ ...filters, ...without }),
                  }))}
                />
                {filtered && (
                  <View style={styles.summary}>
                    <Text tone="muted" accessibilityLiveRegion="polite">
                      {searching
                        ? 'Pesquisando…'
                        : list.total !== undefined && plural(list.total, 'contato', 'contatos')}
                    </Text>
                    <Button title="Limpar filtros" variant="neutral" size="sm" onPress={clear} />
                  </View>
                )}
              </ListHeader>
            </View>
          )
        }
        renderItem={(contact) => (
          <ContactRow
            contact={contact}
            showLast={!!filters.noInteraction || !!filters.sort?.startsWith('lastInteractionAt')}
          />
        )}
        empty={
          blank ? (
            <EmptyState
              illustration="contacts"
              title="Organize seus clientes e contatos"
              description="Cadastre clientes, partes contrárias e parceiros."
              action={add.available ? { label: 'Adicionar contato', ...add.button } : undefined}
            />
          ) : (
            <EmptyState
              illustration="filter"
              title="Nenhum contato encontrado"
              description="Verifique os filtros selecionados."
            />
          )
        }
      />
      <FilterSheet
        open={filtering}
        onClose={() => setFiltering(false)}
        title="Filtros dos contatos"
        initial={filters}
        cleared={{ ...NO_FILTERS, q: filters.q, mine: filters.mine }}
        onApply={setFilters}
      >
        {(draft, change) => (
          <>
            <SelectField
              label="Pessoa ou empresa"
              value={draft.kind}
              onChange={(kind) => change({ kind })}
              options={KIND_OPTIONS}
              clearLabel="Todos"
            />
            <SelectField
              label="Tipo"
              value={draft.isClient}
              onChange={(isClient) => change({ isClient })}
              options={CLIENT_OPTIONS}
              clearLabel="Todos"
            />
            <SelectField
              label="Notificações"
              value={draft.notifications}
              onChange={(notifications) => change({ notifications })}
              options={NOTIFICATION_OPTIONS}
              clearLabel="Todos"
            />
            <SelectField
              label="Tipo de notificação"
              value={draft.notificationType}
              onChange={(notificationType) => change({ notificationType })}
              options={NOTIFICATION_TYPE_OPTIONS}
              clearLabel="Todas"
            />
            {overview && (
              <SelectField
                label="Sem interação"
                hint="Quem ficou sem WhatsApp, e-mail ou atendimento."
                value={draft.noInteraction}
                onChange={(noInteraction) => change({ noInteraction })}
                options={NO_INTERACTION_OPTIONS}
                clearLabel="Todos"
              />
            )}
            {overview && (
              <SelectField
                label="Ordenar por"
                value={draft.sort}
                onChange={(sort) => change({ sort })}
                options={SORT_OPTIONS}
                clearLabel="Nome"
              />
            )}
            <TagsFilterField value={draft.tagIds} onChange={(tagIds) => change({ tagIds })} />
          </>
        )}
      </FilterSheet>
    </Page>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
});
