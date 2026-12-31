import { useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ACTIVITY_TYPE_LABEL,
  ACTIVITY_TYPES,
  PRIORITY_LABEL,
  PRIORITY_LEVELS,
  type ActivityType,
} from '@orvya/shared';
import {
  Button,
  Dropdown,
  FilterButton,
  Icon,
  PageHeader,
  SearchBox,
  Segmented,
  Select,
  Skeleton,
  useConfirm,
  useToast,
  type FilterGroup,
  type MenuItem,
} from '@orvya/ui';
import { useQuickAdd } from '@/app/quickAdd';
import { AddActionButton } from '@/components/AddButton';
import { ErrorCard } from '@/components/ErrorCard';
import { readPreference, useSavePreference } from '@/lib/accountPreference';
import { api, errorMessage } from '@/lib/api';
import { useMe, usePerms } from '@/lib/auth';
import { useMembers } from '@/lib/lookups';
import { activityPermissions } from '@/modules/activities/ActivityBulk';
import type { Activity } from '@/modules/activities/api';
import { useUrlFilters } from '@/modules/views/useUrlFilters';
import { canMoveTo, invalidateStages, useBoard, type BoardFilters, type Stage } from './api';
import { BoardCard, CardGhost } from './BoardCard';
import { BoardArrows } from './BoardArrows';
import { BoardColumn } from './BoardColumn';
import { ALL_ACTIVITIES, countLabel, type CrmTypePage } from './pages';
import { StageModal } from './StageModal';
import { useMoveActivity } from './useMoveActivity';

type Due = 'ALL' | 'TODAY' | 'OVERDUE' | 'UPCOMING';
const DUE: Due[] = ['ALL', 'TODAY', 'OVERDUE', 'UPCOMING'];
/** Sem escolha, as em aberto vão pela data mais próxima e as encerradas, da última para a primeira. */
const SORTS = [
  { value: '', label: 'Ordenar: padrão' },
  { value: 'dueDate:asc', label: 'Data mais próxima' },
  { value: 'dueDate:desc', label: 'Data mais distante' },
  { value: 'priority:desc', label: 'Maior prioridade' },
  { value: 'createdAt:desc', label: 'Criadas por último' },
  { value: 'title:asc', label: 'Título de A a Z' },
];
const instructions = { draggable: 'Para mover pelo teclado, use “Mover para” no menu da atividade.' };
const FOLD = ['collapsed', 'expanded'] as const;
const foldName = (stage: Stage) => `crm_${stage.id}`;

/** CRM: as atividades do escritório em quadro, uma coluna por status. Com `page`, só as de um tipo. */
export default function CrmPage({ page }: { page?: CrmTypePage }) {
  const text = page ?? ALL_ACTIVITIES;
  const boardArea = useRef<HTMLDivElement>(null);
  const types = page ? [page.type] : ACTIVITY_TYPES;
  const me = useMe();
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const move = useMoveActivity();
  const savePreference = useSavePreference();
  const { members, name } = useMembers();
  const { get, set } = useUrlFilters();
  const [editing, setEditing] = useState<Stage | 'new' | null>(null);
  const [dragging, setDragging] = useState<{ activity: Activity; from: Stage } | null>(null);
  const [folded, setFolded] = useState<Record<string, boolean>>({});

  const due = DUE.find((value) => value === get('due')) ?? 'ALL';
  const sort = SORTS.some(({ value }) => value === get('sort')) ? get('sort') : '';
  const chosen = { people: get('people'), types: page ? '' : get('types'), priority: get('priority') };
  const filters: BoardFilters = {
    due: due === 'ALL' ? undefined : due,
    sort: sort || undefined,
    q: get('q') || undefined,
    people: chosen.people || undefined,
    // "Responsável" é só quem responde pela atividade, por si ou pela equipe.
    roles: chosen.people ? 'RESPONSIBLE' : undefined,
    types: page?.type ?? (chosen.types || undefined),
    priority: chosen.priority || undefined,
  };
  const board = useBoard(filters);
  const columns = useMemo(() => board.data?.columns ?? [], [board.data]);
  const stages = columns.map(({ stage }) => stage);
  const canManage = !!board.data?.canManage && !perms.readOnly;
  const people = { meId: me.user.id, name };

  const groups: FilterGroup[] = [
    {
      key: 'people',
      title: 'Responsável',
      multiple: true,
      options: members
        .filter((member) => member.status === 'ACTIVE')
        .map((member) => ({
          value: member.userId,
          label: member.userId === me.user.id ? `${member.name} (eu)` : member.name,
        })),
    },
    // Na página de um tipo, não há o que escolher.
    ...(page
      ? []
      : [
          {
            key: 'types',
            title: 'Tipo',
            multiple: true,
            options: ACTIVITY_TYPES.map((type) => ({ value: type, label: ACTIVITY_TYPE_LABEL[type] })),
          },
        ]),
    {
      key: 'priority',
      title: 'Prioridade',
      allLabel: 'Todas as prioridades',
      options: PRIORITY_LEVELS.map((level) => ({ value: String(level), label: PRIORITY_LABEL[level] })),
    },
  ];

  const isFolded = (stage: Stage) =>
    folded[stage.id] ?? readPreference(me.preferences?.widgetsConfig, foldName(stage), FOLD) === 'collapsed';
  const fold = (stage: Stage, collapsed: boolean) => {
    setFolded((current) => ({ ...current, [stage.id]: collapsed }));
    savePreference(foldName(stage), FOLD, collapsed ? 'collapsed' : 'expanded');
  };

  const change = useMutation({
    mutationFn: ({ run }: { run: () => Promise<unknown>; done: string }) => run(),
    onSuccess: (_r, { done }) => toast.success(done),
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: () => invalidateStages(qc),
  });
  const shift = (index: number, by: -1 | 1) => {
    const ids = stages.map(({ id }) => id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    change.mutate({
      run: () => api.patch('/crm/stages/reorder', { ids }),
      done: 'Ordem dos status atualizada.',
    });
  };
  const remove = async (stage: Stage) => {
    const fallback = stages.find((other) => other.isDefault && other.status === stage.status);
    if (
      await confirm({
        title: `Deseja excluir o status “${stage.name}”?`,
        message: `As atividades dele passam para “${fallback?.name}”. Nenhuma atividade é excluída.`,
        confirmLabel: 'Excluir',
        danger: true,
      })
    )
      change.mutate({ run: () => api.del(`/crm/stages/${stage.id}`), done: 'Status excluído.' });
  };
  const manageItems = (stage: Stage, index: number): MenuItem[] =>
    canManage
      ? [
          { label: 'Editar status', icon: <Icon name="edit" />, onClick: () => setEditing(stage) },
          {
            label: 'Mover para a esquerda',
            icon: <Icon name="arrow-left" />,
            disabled: index === 0 || change.isPending,
            onClick: () => shift(index, -1),
          },
          {
            label: 'Mover para a direita',
            icon: <Icon name="arrow-right" />,
            disabled: index === stages.length - 1 || change.isPending,
            onClick: () => shift(index, 1),
          },
          { separator: true, hidden: stage.isDefault },
          {
            label: 'Excluir status',
            icon: <Icon name="trash-alt" />,
            danger: true,
            hidden: stage.isDefault,
            onClick: () => void remove(stage),
          },
        ]
      : [];

  const canCreate = (type: ActivityType) => !perms.readOnly && perms.canCreateActivity(type);
  const headerItems = ACTIVITY_TYPES.filter(canCreate).map((type) => ({
    label: ACTIVITY_TYPE_LABEL[type],
    onClick: () => quickAdd(type),
  }));

  // No toque, segurar o cartão começa o arraste: um deslize continua rolando a página.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
  const findCard = (id: unknown) => {
    for (const { stage, items } of columns) {
      const activity = items.find((item) => item.id === id);
      if (activity) return { activity, from: stage };
    }
    return null;
  };
  const stageName = (id: unknown) => stages.find((stage) => stage.id === id)?.name ?? '';
  const cardName = (id: unknown) => findCard(id)?.activity.title ?? 'Atividade';
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${cardName(active.id)}: movendo.`,
    onDragOver: ({ active, over }) =>
      over ? `${cardName(active.id)} sobre ${stageName(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? `${cardName(active.id)} solta em ${stageName(over.id)}.`
        : `${cardName(active.id)} voltou ao lugar.`,
    onDragCancel: ({ active }) => `${cardName(active.id)} voltou ao lugar.`,
  };
  const drop = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    const card = findCard(active.id);
    const to = stages.find((stage) => stage.id === over?.id);
    if (card && to && to.id !== card.from.id) void move(card.activity, to);
  };

  return (
    <>
      <PageHeader
        title={text.title}
        actions={
          <>
            {canManage && (
              <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
                Adicionar status
              </Button>
            )}
            {page && canCreate(page.type) && (
              <AddActionButton text={`Adicionar ${page.one}`} onClick={() => quickAdd(page.type)} />
            )}
            {!page && headerItems.length > 0 && (
              <Dropdown
                align="end"
                trigger={(props) => <AddActionButton text="Adicionar atividade" {...props} />}
                items={headerItems}
              />
            )}
          </>
        }
      />
      <div data-fill-page className="flex min-w-0 flex-1 flex-col gap-4">
        <div className="page-toolbar" role="group" aria-label="Controles do quadro">
          <SearchBox
            value={get('q')}
            inputLabel={`Pesquisar ${text.many} no quadro`}
            onCommit={(q) => set({ q })}
          />
          <Segmented<Due>
            ariaLabel="Vencimento"
            value={due}
            onChange={(value) => set({ due: value === 'ALL' ? null : value })}
            options={[
              { value: 'ALL', label: text.due.all },
              { value: 'TODAY', label: text.due.today },
              { value: 'OVERDUE', label: text.due.overdue },
              { value: 'UPCOMING', label: text.due.upcoming },
            ]}
          />
          <FilterButton title="Filtros do quadro" groups={groups} value={chosen} onApply={set} />
          <div className="w-48">
            <Select
              aria-label={`Ordenar ${text.many}`}
              value={sort}
              onChange={(event) => set({ sort: event.target.value })}
              options={SORTS}
            />
          </div>
        </div>

        {board.isError && !board.data ? (
          <ErrorCard error={board.error} onRetry={() => board.refetch()} />
        ) : !board.data ? (
          <Skeleton height={96} count={4} />
        ) : (
          <>
            <DndContext
              sensors={sensors}
              collisionDetection={pointerWithin}
              // A rolagem automática só começa junto à borda: no padrão (20%), a coluna da ponta fugia do ponteiro.
              autoScroll={{ threshold: { x: 0.1, y: 0.15 } }}
              accessibility={{ announcements, screenReaderInstructions: instructions }}
              onDragStart={({ active }) => setDragging(findCard(active.id))}
              onDragCancel={() => setDragging(null)}
              onDragEnd={drop}
            >
              {/* Do fim dos filtros ao fim da janela, sem a página rolar (31/12/2026, pedido do dono): a área cresce com o que sobra, e
                  o quadro, fora do fluxo, não a aumenta com os cartões. Em janela baixa, 320 px. */}
              <div className="relative min-h-80 min-w-0 grow basis-0">
                <div className="absolute inset-0 flex flex-col">
                  <div
                    ref={boardArea}
                    role="region"
                    aria-label={`Quadro de ${text.many}`}
                    aria-busy={board.isPlaceholderData || undefined}
                    tabIndex={0}
                    data-horizontal-scroll
                    // `relative`: sem ele, os textos só para leitor de tela escapam desta rolagem e alargam a página inteira.
                    // A barra do navegador dá lugar às setas dos lados (BoardArrows). Dos dois lados, o quadro passa por cima da
                    // margem da página e se apaga em degradê enquanto há mais colunas ali (`data-more-left` e `data-more-right`); no
                    // começo e no fim, a coluna da ponta respeita a margem.
                    className="relative -mx-4 flex min-h-0 min-w-0 flex-1 scroll-px-4 gap-2 overflow-x-auto px-4 [scrollbar-width:none] data-more-left:mask-l-from-[calc(100%-7rem)] data-more-left:mask-l-to-100% data-more-right:mask-r-from-[calc(100%-7rem)] data-more-right:mask-r-to-100% md:-mx-7 md:scroll-px-7 md:px-7 [&::-webkit-scrollbar]:hidden"
                  >
                    {columns.map((column, index) => {
                      const { stage } = column;
                      return (
                        <BoardColumn
                          key={stage.id}
                          column={column}
                          types={types}
                          text={text}
                          collapsed={isFolded(stage)}
                          onCollapse={(collapsed) => fold(stage, collapsed)}
                          blocked={
                            !!dragging &&
                            !canMoveTo(
                              dragging.activity,
                              activityPermissions(dragging.activity, perms),
                              stage,
                            )
                          }
                          manageItems={manageItems(stage, index)}
                          canCreate={canCreate}
                          onCreate={(type) =>
                            quickAdd(type, { stageId: stage.isDefault ? undefined : stage.id })
                          }
                          onLoadMore={() => board.loadMore(column)}
                        >
                          {column.items.map((activity) => (
                            <BoardCard
                              key={activity.id}
                              activity={activity}
                              stage={stage}
                              stages={stages}
                              permissions={activityPermissions(activity, perms)}
                              people={people}
                              onOpen={() => set({ activity: activity.id })}
                              onMove={(to) => void move(activity, to)}
                            />
                          ))}
                        </BoardColumn>
                      );
                    })}
                  </div>
                  <BoardArrows board={boardArea} columns={columns} />
                </div>
              </div>
              <DragOverlay dropAnimation={null}>
                {dragging && <CardGhost activity={dragging.activity} people={people} />}
              </DragOverlay>
            </DndContext>
            {/* Só para leitor de tela: avisa quantas a busca e os filtros deixaram no quadro. */}
            <p className="sr-only" aria-live="polite">
              {countLabel(board.data.total, text)}
            </p>
          </>
        )}
      </div>
      {editing && (
        <StageModal stage={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />
      )}
    </>
  );
}
