import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Badge } from '@/components/Badge';
import { Icon } from '@/components/Icon';
import { Row, RowMeta, RowText } from '@/components/Row';
import { GroupedList, GroupTitle, ListHeader } from '@/components/Screen';
import { MultiSelectField } from '@/components/Select';
import { EmptyState } from '@/components/States';
import { Text } from '@/components/Text';
import { FilterSheet, SearchToolbar } from '@/components/Toolbar';
import { ContactAssistantCard } from '@/features/assistente/cards';
import { date, dateTime, money } from '@/lib/format';
import { useRefetchOnFocus } from '@/lib/lists';
import { useRefreshAreas } from '@/lib/refresh';
import { colors, space } from '@/theme';
import { ContactHeader } from './ContactHeader';
import { OpenItems } from './OpenItems';
import {
  byMonth,
  detailsOf,
  targetOf,
  TIMELINE_KIND,
  TYPE_LABEL,
  type TimelineItem,
  type TimelineType,
} from './overview';
import { useContactPeek, useContactTimeline } from './queries';
import type { Section } from './sections';
import type { Contact } from './types';

const ALL_TYPES = Object.keys(TYPE_LABEL) as TimelineType[];
const NO_FILTERS = { types: [] as TimelineType[] };

/** Visão geral do contato: quem é, o que está em aberto e tudo o que o escritório fez com ele. Rola sozinha. */
export function OverviewPanel({
  contact,
  onRefresh,
  onSection,
}: {
  contact: Contact;
  onRefresh: () => Promise<unknown>;
  onSection: (section: Section) => void;
}) {
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [filtering, setFiltering] = useState(false);
  const refresh = useRefreshAreas();
  const peek = useContactPeek(contact.id);
  const list = useContactTimeline(contact.id, { q, types: filters.types });
  useRefetchOnFocus(peek);
  useRefetchOnFocus(list.query);
  const { types } = filters;
  const narrowed = !!q || types.length > 0;

  return (
    <>
      <GroupedList
        sections={byMonth(list.items)}
        renderHeader={({ title }) => <GroupTitle title={title} />}
        renderItem={(item, section) => (
          <TimelineRow
            item={item}
            last={item === section.data[section.data.length - 1]}
            onPress={() => {
              const target = targetOf(item);
              if ('href' in target) router.push(target.href);
              else onSection(target.section);
            }}
          />
        )}
        loading={list.query.isPending}
        error={list.query.data ? undefined : list.query.error}
        more={list}
        onRefresh={() => Promise.all([onRefresh(), peek.refetch(), list.query.refetch(), refresh('captain')])}
        header={
          <View>
            <View style={styles.top}>
              <ContactHeader contact={contact} />
              <ContactAssistantCard contactId={contact.id} />
              {peek.data && <OpenItems peek={peek.data} />}
              <Text variant="heading" accessibilityRole="header">
                Linha do tempo
              </Text>
            </View>
            <ListHeader>
              <SearchToolbar
                term={q}
                onSearch={setQ}
                searchLabel="Pesquisar na linha do tempo"
                filterCount={types.length}
                onFilter={() => setFiltering(true)}
                applied={types.map((type) => ({
                  key: type,
                  label: TYPE_LABEL[type],
                  onRemove: () => setFilters({ types: types.filter((other) => other !== type) }),
                }))}
              />
            </ListHeader>
          </View>
        }
        empty={
          <EmptyState
            compact
            illustration={narrowed ? 'filter' : 'inbox'}
            title={narrowed ? 'Nada encontrado' : 'Nenhuma interação registrada'}
            description={
              narrowed
                ? 'Mude a pesquisa ou o filtro.'
                : 'Conversas, atendimentos, atividades concluídas, documentos e assinaturas aparecem aqui.'
            }
          />
        }
      />
      <FilterSheet
        open={filtering}
        onClose={() => setFiltering(false)}
        title="Filtros da linha do tempo"
        initial={filters}
        cleared={NO_FILTERS}
        onApply={setFilters}
      >
        {(draft, change) => (
          <MultiSelectField
            label="Tipo"
            value={draft.types}
            onChange={(next) => change({ types: next })}
            options={(list.first?.types ?? ALL_TYPES).map((value) => ({ value, label: TYPE_LABEL[value] }))}
          />
        )}
      </FilterSheet>
    </>
  );
}

function TimelineRow({ item, last, onPress }: { item: TimelineItem; last: boolean; onPress: () => void }) {
  const { kind, title, text, status, value, matter, direction, dateOnly, at } = item;
  const when = dateOnly ? date(at) : dateTime(at);
  const details = detailsOf(item);
  const said = text && (kind === 'WHATSAPP' && direction === 'OUT' ? `Escritório: ${text}` : text);
  return (
    <Row
      last={last}
      onPress={onPress}
      accessibilityLabel={[details, title, value && money(value), status, said, matter?.title, when]
        .filter(Boolean)
        .join(', ')}
      leading={<Icon name={TIMELINE_KIND[kind].icon} color={colors.muted} style={styles.icon} />}
    >
      <View style={styles.line}>
        <Text variant="medium" numberOfLines={2} style={styles.fill}>
          {title}
        </Text>
        {!!value && <Text variant="medium">{money(value)}</Text>}
      </View>
      {!!said && (
        <RowText muted lines={3}>
          {said}
        </RowText>
      )}
      {!!matter && <RowMeta icon="folder">{matter.title}</RowMeta>}
      <RowMeta>{details}</RowMeta>
      <View style={styles.line}>
        <View style={styles.fill}>
          <RowMeta>{when}</RowMeta>
        </View>
        {!!status && <Badge>{status}</Badge>}
      </View>
    </Row>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { gap: space.xl, paddingHorizontal: space.lg, paddingTop: space.lg },
  icon: { marginTop: 1 },
  line: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm },
});
