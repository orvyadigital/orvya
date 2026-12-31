import { useState, type ReactNode } from 'react';
import { useDroppable } from '@dnd-kit/core';
import { ACTIVITY_TYPE_LABEL, type ActivityType } from '@orvya/shared';
import {
  Button,
  Dropdown,
  Icon,
  CircleIconButton,
  useToast,
  type ButtonProps,
  type MenuItem,
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { errorMessage } from '@/lib/api';
import { useSingleFlight } from '@/lib/useSingleFlight';
import type { BoardColumn as Column } from './api';
import { countLabel, type CrmTypePage } from './pages';
import { StageBadge } from './StageBadge';

/** Uma coluna do quadro: o status com a contagem e as ações, os cartões com rolagem própria e o "Adicionar" no rodapé. */
export function BoardColumn({
  column,
  types,
  text,
  collapsed,
  onCollapse,
  blocked,
  manageItems,
  canCreate,
  onCreate,
  onLoadMore,
  children,
}: {
  column: Column;
  /** O que dá para adicionar aqui: um tipo só abre direto; com mais, o botão abre a lista. */
  types: readonly ActivityType[];
  text: Pick<CrmTypePage, 'one' | 'many' | 'none'>;
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  /** Durante o arraste: a atividade não pode vir para cá. */
  blocked: boolean;
  /** Editar, mover e excluir o status; vazio para quem não gerencia. */
  manageItems: MenuItem[];
  canCreate: (type: ActivityType) => boolean;
  onCreate: (type: ActivityType) => void;
  onLoadMore: () => Promise<void>;
  children: ReactNode;
}) {
  const { stage, total, items, nextCursor } = column;
  const toast = useToast();
  const flight = useSingleFlight();
  const [loading, setLoading] = useState(false);
  const { setNodeRef, isOver } = useDroppable({ id: stage.id, disabled: blocked });
  // A atividade nasce em aberto: só se adiciona direto nas colunas em aberto.
  const addItems: MenuItem[] =
    stage.status === 'OPEN'
      ? types.filter(canCreate).map((type) => ({
          label: ACTIVITY_TYPE_LABEL[type],
          onClick: () => onCreate(type),
        }))
      : [];
  const addButton = (props: ButtonProps) => (
    <Button
      {...props}
      variant="ghost"
      size="sm"
      className="w-full justify-start"
      icon={<Icon name="plus" />}
      aria-label={`Adicionar ${text.one} em ${stage.name}`}
    >
      Adicionar
    </Button>
  );
  const loadMore = () =>
    void flight(async () => {
      setLoading(true);
      try {
        await onLoadMore();
      } catch (error) {
        toast.error(errorMessage(error));
      } finally {
        setLoading(false);
      }
    });
  const frame = cn(
    'flex h-full shrink-0 flex-col rounded-xl bg-muted transition-[background-color,opacity]',
    isOver && 'bg-primary/10 ring-2 ring-primary ring-inset',
    blocked && 'opacity-50',
  );

  if (collapsed)
    return (
      <section ref={setNodeRef} aria-label={stage.name} className={cn(frame, 'w-12 items-center gap-3 py-3')}>
        <CircleIconButton
          label={`Expandir ${stage.name}`}
          aria-expanded={false}
          size="icon-xs"
          onClick={() => onCollapse(false)}
        >
          <Icon name="angle-right" />
        </CircleIconButton>
        <span className="text-sm font-semibold text-muted-foreground tabular-nums">
          {total.toLocaleString('pt-BR')}
        </span>
        <StageBadge
          stage={stage}
          className="max-h-60 font-semibold text-foreground [writing-mode:vertical-rl]"
        />
      </section>
    );

  return (
    <section ref={setNodeRef} aria-label={stage.name} className={cn(frame, 'group/column w-[280px]')}>
      <header className="flex min-h-12 items-center gap-2 px-3 py-2">
        <h2 className="m-0 flex min-w-0 text-sm leading-none">
          <StageBadge stage={stage} className="font-semibold text-foreground" />
        </h2>
        <span className="text-sm font-semibold text-muted-foreground tabular-nums">
          <span aria-hidden>{total.toLocaleString('pt-BR')}</span>
          <span className="sr-only">{countLabel(total, text)}</span>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1 opacity-0 group-has-focus-visible/column:opacity-100 group-hover/column:opacity-100 has-aria-expanded:opacity-100 pointer-coarse:opacity-100">
          {manageItems.length > 0 && (
            <Dropdown
              align="end"
              trigger={(props) => (
                <CircleIconButton {...props} label={`Ações do status ${stage.name}`} size="icon-xs">
                  <Icon name="ellipsis-h" />
                </CircleIconButton>
              )}
              items={manageItems}
            />
          )}
          <CircleIconButton label={`Recolher ${stage.name}`} size="icon-xs" onClick={() => onCollapse(true)}>
            <Icon name="angle-left" />
          </CircleIconButton>
        </span>
      </header>
      <div className="board-column-scroll min-h-0 flex-1 overflow-y-auto pr-0.5 pb-2 pl-2 pointer-coarse:pr-2">
        {items.length > 0 ? (
          <ul className="m-0 flex flex-col gap-2 p-0">{children}</ul>
        ) : (
          <p className="m-0 px-1 py-6 text-center text-sm text-muted-foreground">{text.none}</p>
        )}
        {nextCursor && (
          <Button variant="link" size="sm" className="mt-2 w-full" loading={loading} onClick={loadMore}>
            Mostrar mais
          </Button>
        )}
      </div>
      {addItems.length > 0 && (
        <footer className="px-2 pb-2">
          {types.length === 1 ? (
            addButton({ onClick: () => onCreate(types[0]) })
          ) : (
            <Dropdown trigger={addButton} items={addItems} />
          )}
        </footer>
      )}
    </section>
  );
}
