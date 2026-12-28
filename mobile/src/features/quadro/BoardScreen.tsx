import { Stack } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import {
  ACTIVITY_TYPE_LABEL,
  ACTIVITY_TYPES,
  PRIORITY_LABEL,
  PRIORITY_LEVELS,
  type ActivityType,
} from '@orvya/shared';
import { Counter } from '@/components/Badge';
import { useBottomSpace } from '@/components/BottomSpace';
import { IconButton } from '@/components/Button';
import { headerIcons, useHeaderLeft } from '@/components/Header';
import { SkeletonRows } from '@/components/Loading';
import type { MenuAction } from '@/components/Menu';
import { ListHeader } from '@/components/Screen';
import { MultiSelectField, SelectField } from '@/components/Select';
import { ErrorState } from '@/components/States';
import { Block, Page } from '@/components/Surface';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { FilterSheet, SearchToolbar, type AppliedFilter } from '@/components/Toolbar';
import { activityPermissions } from '@/features/atividades/rules';
import { useActivityActions } from '@/features/atividades/useActivityActions';
import { addActions } from '@/features/comum/addActions';
import { useMemberOptions } from '@/features/comum/fields';
import { useMembers } from '@/features/comum/lookups';
import { TagDot } from '@/features/etiquetas/TagDot';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { confirm } from '@/lib/dialogs';
import { plural } from '@/lib/format';
import { useRefetchOnFocus, useRefresh } from '@/lib/lists';
import { useRefreshAreas } from '@/lib/refresh';
import { colors, space } from '@/theme';
import { BoardCard } from './BoardCard';
import { useBoard } from './queries';
import { canMoveTo, type BoardColumn, type Stage } from './stages';
import { StageSheet } from './StageSheet';

const DUE = [
  { value: 'TODAY', label: 'Vencem hoje' },
  { value: 'OVERDUE', label: 'Atrasadas' },
  { value: 'UPCOMING', label: 'Próximas' },
];
/** Sem escolha, as em aberto vão pela data mais próxima e as encerradas, da última para a primeira. */
const SORTS = [
  { value: 'dueDate:asc', label: 'Data mais próxima' },
  { value: 'dueDate:desc', label: 'Data mais distante' },
  { value: 'priority:desc', label: 'Maior prioridade' },
  { value: 'createdAt:desc', label: 'Criadas por último' },
  { value: 'title:asc', label: 'Título de A a Z' },
];
const labelOf = (options: { value: string; label: string }[], value: string | null) =>
  options.find((option) => option.value === value)?.label ?? '';

interface Filters {
  due: string | null;
  sort: string | null;
  people: string[];
  types: ActivityType[];
  priority: string | null;
}
const CLEARED: Filters = { due: null, sort: null, people: [], types: [], priority: null };
const TYPES = ACTIVITY_TYPES.map((type) => ({
  value: type,
  label: ACTIVITY_TYPE_LABEL[type],
}));
const PRIORITIES = PRIORITY_LEVELS.map((level) => ({ value: String(level), label: PRIORITY_LABEL[level] }));

/** O pedaço da próxima coluna que aparece ao lado mostra que o quadro continua. */
const PEEK = 44;
const MAX_COLUMN = 340;
const GAP = space.md;

/** Quadro das atividades: uma coluna por status do escritório, lado a lado. */
export function BoardScreen() {
  const perms = usePerms();
  const toast = useToast();
  const refresh = useRefreshAreas();
  const headerLeft = useHeaderLeft();
  const { nameOf } = useMembers();
  const people = useMemberOptions();
  const { width } = useWindowDimensions();
  const [term, setTerm] = useState('');
  const [filters, setFilters] = useState(CLEARED);
  const [filtering, setFiltering] = useState(false);
  const [editing, setEditing] = useState<Stage | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const { query, loadMore } = useBoard({
    q: term || undefined,
    due: filters.due ?? undefined,
    sort: filters.sort ?? undefined,
    people: filters.people.join(',') || undefined,
    // "Responsável" é só quem responde pela atividade, por si ou pela equipe.
    roles: filters.people.length ? 'RESPONSIBLE' : undefined,
    types: filters.types.join(',') || undefined,
    priority: filters.priority ?? undefined,
  });
  useRefetchOnFocus(query);
  const actions = useActivityActions();

  const board = query.data;
  const stages = board?.columns.map(({ stage }) => stage) ?? [];
  const canManage = !!board?.canManage && !perms.readOnly;
  const columnWidth = Math.min(MAX_COLUMN, width - space.lg - GAP - PEEK);

  const change = async (run: () => Promise<unknown>, done: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await run();
      toast.success(done);
    } catch (error) {
      toast.error(error);
    } finally {
      setBusy(false);
      void refresh('crm', 'activities');
    }
  };
  const shift = (index: number, by: -1 | 1) => {
    const ids = stages.map(({ id }) => id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    void change(() => api.patch('/crm/stages/reorder', { ids }), 'Ordem dos status atualizada.');
  };
  const remove = async (stage: Stage) => {
    const fallback = stages.find((other) => other.isDefault && other.status === stage.status);
    const confirmed = await confirm({
      title: `Deseja excluir o status “${stage.name}”?`,
      message: `As atividades dele passam para “${fallback?.name}”. Nenhuma atividade é excluída.`,
      confirmLabel: 'Excluir',
      destructive: true,
    });
    if (confirmed) await change(() => api.del(`/crm/stages/${stage.id}`), 'Status excluído.');
  };
  const manage = (stage: Stage, index: number): MenuAction[] =>
    canManage
      ? [
          { label: 'Editar status', icon: 'edit', onPress: () => setEditing(stage) },
          {
            label: 'Mover para a esquerda',
            icon: 'arrow-left',
            disabled: index === 0 || busy,
            onPress: () => shift(index, -1),
          },
          {
            label: 'Mover para a direita',
            icon: 'arrow-right',
            disabled: index === stages.length - 1 || busy,
            onPress: () => shift(index, 1),
          },
          {
            label: 'Excluir status',
            icon: 'trash-alt',
            destructive: true,
            hidden: stage.isDefault,
            onPress: () => void remove(stage),
          },
        ]
      : [];
  const add = (stage?: Stage) =>
    addActions(
      perms,
      ['TASK', 'EVENT', 'DEADLINE', 'HEARING'],
      {},
      stage && !stage.isDefault ? { fase: stage.id } : {},
    );

  const patch = (next: Partial<Filters>) => setFilters({ ...filters, ...next });
  const applied: AppliedFilter[] = [
    filters.due && { key: 'due', label: labelOf(DUE, filters.due), onRemove: () => patch({ due: null }) },
    filters.people.length > 0 && {
      key: 'people',
      label: `Responsável: ${filters.people.map(nameOf).join(', ')}`,
      onRemove: () => patch({ people: [] }),
    },
    filters.types.length > 0 && {
      key: 'types',
      label: `Tipo: ${filters.types.map((type) => ACTIVITY_TYPE_LABEL[type]).join(', ')}`,
      onRemove: () => patch({ types: [] }),
    },
    filters.priority && {
      key: 'priority',
      label: `Prioridade: ${labelOf(PRIORITIES, filters.priority)}`,
      onRemove: () => patch({ priority: null }),
    },
    filters.sort && {
      key: 'sort',
      label: `Ordem: ${labelOf(SORTS, filters.sort)}`,
      onRemove: () => patch({ sort: null }),
    },
  ].filter((filter): filter is AppliedFilter => !!filter);

  return (
    <Page grouped>
      <Stack.Screen
        options={{
          title: 'Quadro de atividades',
          headerLeft,
          headerRight: () =>
            headerIcons([
              {
                icon: 'plus',
                label: 'Adicionar atividade',
                hidden: !add().length,
                menu: { actions: add() },
              },
              {
                icon: 'ellipsis-h',
                label: 'Mais opções',
                hidden: !canManage,
                menu: {
                  actions: [{ label: 'Adicionar status', icon: 'plus', onPress: () => setEditing('new') }],
                },
              },
            ]),
        }}
      />
      <ListHeader>
        <SearchToolbar
          term={term}
          onSearch={setTerm}
          searchLabel="Pesquisar atividades no quadro"
          filterCount={applied.length}
          onFilter={() => setFiltering(true)}
          applied={applied}
        />
      </ListHeader>
      {!board ? (
        query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : (
          <SkeletonRows rows={6} />
        )
      ) : (
        <ScrollView
          horizontal
          testID="quadro"
          accessibilityLabel="Quadro de atividades"
          showsHorizontalScrollIndicator={false}
          keyboardDismissMode="on-drag"
          decelerationRate="fast"
          // No celular, para sempre com uma coluna inteira à vista.
          snapToInterval={columnWidth + GAP}
          disableIntervalMomentum
          style={styles.fill}
          contentContainerStyle={styles.columns}
        >
          {board.columns.map((column, index) => (
            <Column
              key={column.stage.id}
              column={column}
              width={columnWidth}
              manage={manage(column.stage, index)}
              add={add(column.stage)}
              onRefresh={() => query.refetch()}
              onEnd={() => void loadMore(column)}
              menuOf={(activity) => {
                const can = activityPermissions(activity, perms);
                const moves: MenuAction[] = stages
                  .filter((to) => to.id !== column.stage.id && canMoveTo(activity, can, to))
                  .map((to) => ({
                    label: `Mover para ${to.name}`,
                    icon: 'exchange',
                    onPress: () => void actions.move(activity, to),
                  }));
                const [first, ...rest] = actions.menuOf(activity).actions;
                return {
                  actions: [...moves, ...(first ? [{ ...first, divided: moves.length > 0 }] : []), ...rest],
                };
              }}
            />
          ))}
        </ScrollView>
      )}
      <FilterSheet
        open={filtering}
        onClose={() => setFiltering(false)}
        title="Filtros do quadro"
        initial={filters}
        cleared={CLEARED}
        onApply={setFilters}
      >
        {(value, set) => (
          <>
            <SelectField
              label="Vencimento"
              value={value.due}
              onChange={(due) => set({ due })}
              options={DUE}
              clearLabel="Todas"
              placeholder="Todas"
            />
            <MultiSelectField
              label="Responsável"
              placeholder="Todas as pessoas"
              value={value.people}
              onChange={(chosen) => set({ people: chosen })}
              options={people}
            />
            <MultiSelectField
              label="Tipo"
              placeholder="Todos os tipos"
              value={value.types}
              onChange={(types) => set({ types: types as ActivityType[] })}
              options={TYPES}
            />
            <SelectField
              label="Prioridade"
              value={value.priority}
              onChange={(priority) => set({ priority })}
              options={PRIORITIES}
              clearLabel="Todas as prioridades"
              placeholder="Todas as prioridades"
            />
            <SelectField
              label="Ordenar"
              value={value.sort}
              onChange={(sort) => set({ sort })}
              options={SORTS}
              clearLabel="Padrão"
              placeholder="Padrão"
            />
          </>
        )}
      </FilterSheet>
      <StageSheet stage={editing} onClose={() => setEditing(null)} />
      {actions.sheets}
    </Page>
  );
}

function Column({
  column: { stage, items, total },
  width,
  manage,
  add,
  menuOf,
  onRefresh,
  onEnd,
}: {
  column: BoardColumn;
  width: number;
  manage: MenuAction[];
  add: MenuAction[];
  menuOf: (activity: BoardColumn['items'][number]) => { actions: MenuAction[] };
  onRefresh: () => Promise<unknown>;
  onEnd: () => void;
}) {
  const bottom = useBottomSpace();
  const refresh = useRefresh(onRefresh);
  return (
    <View style={{ width }}>
      <View style={styles.head}>
        <View
          accessible
          accessibilityRole="header"
          accessibilityLabel={`${stage.name}, ${plural(total, 'atividade', 'atividades')}`}
          style={styles.name}
        >
          <TagDot color={stage.color} />
          <Text variant="heading" numberOfLines={1} style={styles.title}>
            {stage.name}
          </Text>
          <Counter value={total} />
        </View>
        {add.length > 0 && (
          <IconButton
            small
            variant="plain"
            icon="plus"
            label={`Adicionar atividade em ${stage.name}`}
            menu={{ actions: add }}
          />
        )}
        {manage.length > 0 && (
          <IconButton
            small
            variant="plain"
            icon="ellipsis-h"
            label={`Opções do status ${stage.name}`}
            menu={{ actions: manage }}
          />
        )}
      </View>
      <FlatList
        data={items}
        keyExtractor={({ id }) => id}
        renderItem={({ item }) => (
          <Block>
            <BoardCard activity={item} menu={menuOf(item)} />
          </Block>
        )}
        nestedScrollEnabled
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl {...refresh} tintColor={colors.muted} />}
        onEndReached={onEnd}
        onEndReachedThreshold={0.6}
        contentContainerStyle={[styles.cards, { paddingBottom: bottom + space.xxl }]}
        ListEmptyComponent={
          <Text tone="muted" align="center" style={styles.none}>
            Nenhuma atividade
          </Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  columns: { gap: GAP, paddingHorizontal: space.lg },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.xs, minHeight: 44 },
  name: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  title: { flexShrink: 1 },
  cards: { gap: space.sm, paddingTop: space.xs },
  none: { paddingVertical: space.xxl },
});
