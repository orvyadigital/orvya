import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  closestCorners,
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  Button,
  Checkbox,
  Disclosure,
  Icon,
  type IconName,
  Modal,
  RadioGroup,
  Select,
  useToast,
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { APP_NAV_ICONS } from '@/layouts/navIcons';
import { api, errorMessage } from '@/lib/api';
import { ME_KEY, useRefreshMe, type Me } from '@/lib/auth';
import { useEditorGuard } from '@/lib/useEditorGuard';
import {
  encodeLayout,
  HOME_BLOCKS,
  HOME_ZONES,
  hideBlock,
  moveBlock,
  placeBlock,
  showBlock,
  visibleBlocks,
  zoneOf,
  type ActivityDisplay,
  type HomeBlock,
  type HomeLayout,
  type HomeZone,
} from './homeLayout';

const BLOCK: Record<HomeBlock, { label: string; short: string }> = {
  summary: { label: 'Compromissos, processos e assinaturas', short: 'Resumo' },
  finance: { label: 'Financeiro e cobranças', short: 'Financeiro' },
  activities: { label: 'Atividades', short: 'Atividades' },
  calendar: { label: 'Calendário', short: 'Calendário' },
};
/** A ordem na lista, com as atividades, que abrem as opções de exibição, no fim. A de `HOME_BLOCKS` é a da gravação. */
const LISTED: HomeBlock[] = [...HOME_BLOCKS.filter((block) => block !== 'activities'), 'activities'];
const BLOCK_ICON: Record<HomeBlock, IconName> = {
  summary: APP_NAV_ICONS.matters,
  finance: APP_NAV_ICONS.financial,
  activities: 'tasks',
  calendar: APP_NAV_ICONS.calendar,
};
const ZONE: Record<HomeZone, string> = {
  top: 'Em cima',
  main: 'Principal',
  side: 'Lateral',
  bottom: 'Embaixo',
};
const isZone = (id: unknown): id is HomeZone => HOME_ZONES.includes(id as HomeZone);
const nameOf = (id: unknown) => (isZone(id) ? ZONE[id] : (BLOCK[id as HomeBlock]?.label ?? ''));

/** O que está debaixo do ponteiro (o bloco antes do lugar que o contém); fora de tudo, o mais próximo. */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  if (!hits.length) return closestCorners(args);
  const block = hits.find((hit) => !isZone(hit.id) && hit.id !== args.active.id);
  const zone = hits.find((hit) => isZone(hit.id));
  return [block ?? zone ?? hits[0]];
};

const announcements: Announcements = {
  onDragStart: ({ active }) => `${nameOf(active.id)}: movendo.`,
  onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} sobre ${nameOf(over.id)}.` : undefined),
  onDragEnd: ({ active, over }) =>
    over ? `${nameOf(active.id)} solto em ${nameOf(over.id)}.` : `${nameOf(active.id)} voltou ao lugar.`,
  onDragCancel: ({ active }) => `${nameOf(active.id)} voltou ao lugar.`,
};
const instructions = { draggable: 'Use as setas do teclado para mudar o bloco de ordem e de lugar.' };

const bar = 'rounded-[2px] bg-current opacity-25';
/** Miniatura do conteúdo do bloco, do jeito que ele fica no lugar (na lateral, um item por linha). */
function Sketch({ block, narrow }: { block: HomeBlock; narrow: boolean }) {
  if (block === 'calendar')
    return (
      <span aria-hidden className="grid w-14 max-w-full grid-cols-7 gap-0.5">
        {Array.from({ length: 28 }, (_, i) => (
          <span key={i} className={cn(bar, 'aspect-square')} />
        ))}
      </span>
    );
  if (block === 'activities')
    return (
      <span aria-hidden className="flex flex-col gap-1">
        {[1, 2, 3].map((i) => (
          <span key={i} className={cn(bar, 'h-1')} />
        ))}
      </span>
    );
  const cards = block === 'summary' ? 3 : 4;
  return (
    <span aria-hidden className={cn('gap-1', narrow ? 'flex flex-col' : 'flex')}>
      {Array.from({ length: cards }, (_, i) => (
        <span key={i} className={cn(bar, narrow ? 'h-1.5' : 'h-4 flex-1')} />
      ))}
    </span>
  );
}

const line = 'h-1 rounded-full bg-current opacity-25';
/** As de hoje: uma lista, com o círculo de concluir em cada linha. */
const todayArt = (
  <span className="flex h-16 flex-col justify-center gap-2 rounded-md border border-border bg-background px-2.5 text-secondary-foreground">
    {['w-3/4', 'w-1/2', 'w-2/3'].map((width) => (
      <span key={width} className="flex items-center gap-2">
        <span className="size-2.5 shrink-0 rounded-full border-[1.5px] border-primary-action" />
        <span className={cn(line, width)} />
      </span>
    ))}
  </span>
);
/** O calendário de conteúdo: os cartões à esquerda e, ao lado, o conteúdo do escolhido. */
const contentArt = (
  <span className="flex h-16 overflow-hidden rounded-md border border-border bg-background text-secondary-foreground">
    <span className="flex w-2/5 flex-col justify-center gap-1 border-r border-border p-1.5">
      {[true, false, false].map((current, index) => (
        <span
          key={index}
          className={cn(
            'flex h-3.5 items-center rounded-[3px] border px-1',
            current ? 'border-primary-action bg-primary/10' : 'border-border',
          )}
        >
          <span className={cn(line, 'w-3/4')} />
        </span>
      ))}
    </span>
    <span className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 px-2.5">
      <span className="h-1.5 w-1/2 rounded-full bg-primary-action" />
      <span className={cn(line, 'w-full')} />
      <span className={cn(line, 'w-full')} />
      <span className={cn(line, 'w-2/3')} />
    </span>
  </span>
);
const DISPLAY_OPTIONS = [
  {
    value: 'today' as const,
    label: 'Atividades de hoje',
    description: 'Uma lista com as de hoje e as atrasadas.',
    art: todayArt,
  },
  {
    value: 'content' as const,
    label: 'Calendário de conteúdo',
    description: 'Escolha à esquerda e veja os detalhes ao lado.',
    art: contentArt,
  },
];

const tileClass =
  'flex w-full min-w-0 flex-col gap-1.5 rounded-control-sm border border-border bg-card p-2 text-left text-secondary-foreground';
function Tile({ block, narrow }: { block: HomeBlock; narrow: boolean }) {
  return (
    <>
      <span className="flex min-w-0 items-center gap-1 text-xs text-foreground">
        {/* Na lateral do desenho, só o nome: com o ícone, ele não cabe. */}
        {!narrow && <Icon name={BLOCK_ICON[block]} aria-hidden className="size-3! shrink-0" />}
        <span className="min-w-0 truncate">{BLOCK[block].short}</span>
      </span>
      <Sketch block={block} narrow={narrow} />
    </>
  );
}

function DraggableTile({
  block,
  zone,
  onKey,
}: {
  block: HomeBlock;
  zone: HomeZone;
  onKey: (block: HomeBlock, key: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onKeyDown={(event) => {
        if (!event.key.startsWith('Arrow')) return;
        event.preventDefault();
        onKey(block, event.key);
      }}
      aria-roledescription="bloco que pode ser arrastado"
      aria-label={`${BLOCK[block].label}, em ${ZONE[zone]}`}
      data-tile={block}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        tileClass,
        'cursor-grab touch-none select-none hover:border-primary',
        isDragging && 'opacity-40',
      )}
    >
      <Tile block={block} narrow={zone === 'side'} />
    </div>
  );
}

function DropZone({
  zone,
  items,
  className,
  onKey,
}: {
  zone: HomeZone;
  items: HomeBlock[];
  className?: string;
  onKey: (block: HomeBlock, key: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: zone });
  return (
    <SortableContext items={items} strategy={verticalListSortingStrategy}>
      <div
        ref={setNodeRef}
        role="group"
        aria-label={ZONE[zone]}
        data-zone={zone}
        className={cn(
          'flex min-w-0 flex-col gap-1.5 rounded-control-md border border-dashed border-border p-1.5 transition-colors',
          isOver && 'border-primary bg-primary/5',
          className,
        )}
      >
        {items.map((block) => (
          <DraggableTile key={block} block={block} zone={zone} onKey={onKey} />
        ))}
        {!items.length && <span className="m-auto text-xs text-muted-foreground">{ZONE[zone]}</span>}
      </div>
    </SortableContext>
  );
}

/** Mini desenho da página: os blocos visíveis nos seus lugares, para arrastar e soltar. */
function Wireframe({
  layout,
  onChange,
  onDragging,
}: {
  layout: HomeLayout;
  onChange: (layout: HomeLayout) => void;
  onDragging: (dragging: boolean) => void;
}) {
  const [active, setActive] = useState<HomeBlock | null>(null);
  const before = useRef(layout);
  const root = useRef<HTMLDivElement>(null);
  // Ao mudar de lugar pelo teclado, o bloco é montado de novo no outro lugar: o foco vai com ele.
  const focus = useRef<HomeBlock | null>(null);
  const [status, setStatus] = useState('');
  useLayoutEffect(() => {
    if (!focus.current) return;
    root.current?.querySelector<HTMLElement>(`[data-tile='${focus.current}']`)?.focus();
    focus.current = null;
  }, [layout]);
  const onKey = (block: HomeBlock, key: string) => {
    const next = moveBlock(layout, block, key);
    const zone = zoneOf(next, block);
    if (next === layout || !zone) return;
    focus.current = block;
    setStatus(
      `${BLOCK[block].label} em ${ZONE[zone]}, posição ${next[zone].indexOf(block) + 1} de ${next[zone].length}.`,
    );
    onChange(next);
  };
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  // Entre lugares, o bloco já entra no novo enquanto é arrastado, para a pessoa ver onde ele cai.
  const onDragOver = ({ active: item, over }: DragOverEvent) => {
    if (!over || over.id === item.id) return;
    const block = item.id as HomeBlock;
    const zone = isZone(over.id) ? over.id : zoneOf(layout, over.id as HomeBlock);
    if (!zone || zone === zoneOf(layout, block)) return;
    if (isZone(over.id)) return onChange(placeBlock(layout, block, zone));
    const rect = item.rect.current.translated;
    const below = !!rect && rect.top + rect.height / 2 > over.rect.top + over.rect.height / 2;
    onChange(placeBlock(layout, block, zone, layout[zone].indexOf(over.id as HomeBlock) + (below ? 1 : 0)));
  };
  const onDragEnd = ({ active: item, over }: DragEndEvent) => {
    onDragging(false);
    setActive(null);
    if (!over) return onChange(before.current);
    if (isZone(over.id) || over.id === item.id) return;
    const block = item.id as HomeBlock;
    const zone = zoneOf(layout, over.id as HomeBlock);
    if (zone && zone === zoneOf(layout, block))
      onChange(placeBlock(layout, block, zone, layout[zone].indexOf(over.id as HomeBlock)));
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collision}
      accessibility={{ announcements, screenReaderInstructions: instructions }}
      onDragStart={({ active: item }) => {
        before.current = layout;
        onDragging(true);
        setActive(item.id as HomeBlock);
      }}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        onDragging(false);
        setActive(null);
        onChange(before.current);
      }}
    >
      <div
        ref={root}
        role="group"
        aria-label="Desenho da página"
        className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-border bg-muted/40 p-3"
      >
        <span aria-hidden className="mb-1 flex items-center justify-between text-muted-foreground">
          <span className={cn(bar, 'h-2 w-20')} />
          <Icon name="th-large" className="size-3!" />
        </span>
        <DropZone zone="top" onKey={onKey} items={layout.top} className="min-h-9" />
        <div className="grid grid-cols-[minmax(0,1fr)_34%] gap-1.5">
          <DropZone zone="main" onKey={onKey} items={layout.main} className="min-h-24" />
          <DropZone zone="side" onKey={onKey} items={layout.side} className="min-h-24" />
        </div>
        <DropZone zone="bottom" onKey={onKey} items={layout.bottom} className="min-h-9" />
      </div>
      <span role="status" className="sr-only">
        {status}
      </span>
      {createPortal(
        <DragOverlay zIndex={2000} dropAnimation={null}>
          {active && (
            <div className={cn(tileClass, 'cursor-grabbing border-primary shadow-md')}>
              <Tile block={active} narrow={zoneOf(layout, active) === 'side'} />
            </div>
          )}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}

/** Os lugares num texto só, para comparar. */
const placesOf = (layout: HomeLayout) => HOME_ZONES.map((zone) => `${zone}:${layout[zone].join()}`).join(' ');

/** Escolhe os blocos do Início, o lugar de cada um e como as atividades aparecem. Ao menos um fica sempre visível. */
export function HomeBlocksModal({
  layout: initial,
  canFinance,
  display,
  onDisplay,
  onClose,
}: {
  layout: HomeLayout;
  canFinance: boolean;
  display: ActivityDisplay;
  onDisplay: (display: ActivityDisplay) => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const qc = useQueryClient();
  const refreshMe = useRefreshMe();
  const [layout, setLayout] = useState(initial);
  const [view, setView] = useState(display);
  const visible = visibleBlocks(layout);
  const save = useMutation({
    mutationFn: async () => {
      // Só a exibição mudou: os lugares seguem como estão, sem virar uma escolha da pessoa.
      if (placesOf(layout) === placesOf(initial)) return null;
      const config = encodeLayout(layout);
      // Sem acesso ao Financeiro, a escolha anterior sobre ele fica como está.
      const sent = Object.entries(config).filter(([key]) => canFinance || !key.includes('finance'));
      return api.put<{ widgetsConfig: Record<string, boolean> }>('/me/preferences', {
        widgetsConfig: Object.fromEntries(sent),
      });
    },
    onSuccess: (saved) => {
      if (saved) {
        const { widgetsConfig } = saved;
        qc.setQueryData<Me | null>(ME_KEY, (me) =>
          me?.preferences ? { ...me, preferences: { ...me.preferences, widgetsConfig } } : me,
        );
        void refreshMe();
        void qc.invalidateQueries({ queryKey: ['me', 'preferences'] });
      }
      toast.success('Início atualizado.');
      editor.commit();
      // Depois do `commit`: a troca mexe no endereço, e o aviso de mudança sem salvar não pode aparecer.
      if (view !== display) onDisplay(view);
      onClose();
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const editor = useEditorGuard([placesOf(layout), view], save.isPending);
  // O Esc que cancela o arraste não fecha o modal junto.
  const dragging = useRef(false);
  const onDragging = (value: boolean) => {
    if (value) dragging.current = true;
    else setTimeout(() => (dragging.current = false));
  };
  const requestClose = () => {
    if (!dragging.current) void editor.close(onClose);
  };
  return (
    <Modal
      open
      onClose={requestClose}
      size="wide"
      title="Blocos do Início"
      footer={
        <>
          <Button variant="outline" onClick={requestClose}>
            Cancelar
          </Button>
          <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!editor.dirty}>
            Salvar
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
        <div className="min-w-0">
          <ul className="m-0 flex list-none flex-col gap-4 p-0" aria-label="Blocos">
            {LISTED.filter((block) => canFinance || block !== 'finance').map((block) => {
              const zone = zoneOf(layout, block);
              return (
                <li key={block} className="flex min-w-0 flex-wrap items-center justify-between gap-3">
                  <Checkbox
                    className="min-w-0 flex-1"
                    label={BLOCK[block].label}
                    checked={!!zone}
                    // O último bloco visível não pode ser desmarcado.
                    disabled={!!zone && visible.length === 1}
                    onCheckedChange={(checked) =>
                      setLayout(checked === true ? showBlock(layout, block) : hideBlock(layout, block))
                    }
                  />
                  <div className="w-30 shrink-0">
                    {zone && (
                      <Select
                        aria-label={`Lugar de ${BLOCK[block].label}`}
                        value={zone}
                        options={HOME_ZONES.map((value) => ({ value, label: ZONE[value] }))}
                        onChange={(event) =>
                          setLayout(placeBlock(layout, block, event.target.value as HomeZone))
                        }
                      />
                    )}
                  </div>
                  {zone && block === 'activities' && (
                    <Disclosure
                      className="w-full"
                      title={`Exibição: ${DISPLAY_OPTIONS.find(({ value }) => value === view)?.label}`}
                    >
                      <RadioGroup
                        variant="cards"
                        ariaLabel="Como mostrar as atividades"
                        value={view}
                        onChange={setView}
                        options={DISPLAY_OPTIONS}
                      />
                    </Disclosure>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-4 mb-0 text-sm text-muted-foreground">
            Mantenha ao menos um bloco. Lugar vazio não aparece na página: os outros blocos ocupam o espaço.
          </p>
        </div>
        <div className="min-w-0">
          <p className="m-0 mb-2 text-sm text-muted-foreground">
            Arraste os blocos para mudar o lugar e a ordem.
          </p>
          <Wireframe layout={layout} onChange={setLayout} onDragging={onDragging} />
        </div>
      </div>
    </Modal>
  );
}
