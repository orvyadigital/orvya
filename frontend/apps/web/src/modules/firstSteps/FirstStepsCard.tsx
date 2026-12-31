import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { Icon, Tooltip } from '@orvya/ui';
import { Progress } from '@orvya/ui/shadcn/progress';
import { useSidebar } from '@orvya/ui/shadcn/sidebar';
import { cn } from '@orvya/ui/lib/utils';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { useDrives } from '@/modules/drive/DriveProvider';
import { FIRST_STEPS_PATH, useFirstStepsRefresh, useHiddenPiece, useStepsCard } from './api';
import { useOpenStep } from './useOpenStep';

/** Quem viu o cartão com algo por fazer nesta visita: só para essas pessoas ele comemora o fim. */
const started = new Set<string>();

const ROW =
  'flex min-h-7 w-full min-w-0 items-center gap-2 rounded-full border-0 bg-transparent px-1.5 text-left text-sm pointer-coarse:min-h-11';

/**
 * Primeiros passos no pé do menu lateral: o título, que abre a página, o andamento e três linhas, com os próximos passos e,
 * na frente deles, o último concluído, riscado. A linha pendente abre direto a etapa. Some no X ou quando tudo está feito.
 * No menu recuado, só o ícone, que abre a página.
 */
export function FirstStepsCard() {
  const me = useMe();
  const card = useStepsCard();
  const [, hide] = useHiddenPiece('first_steps');
  const drives = useDrives();
  const { short, open } = useOpenStep();
  const { isMobile, setOpenMobile } = useSidebar();
  useFirstStepsRefresh(!!card);

  const person = `${me.user.id}:${me.tenant?.id}`;
  const finished = !!card && card.done === card.total;
  const pending = !!card && !finished;
  useEffect(() => {
    if (pending) started.add(person);
  }, [pending, person]);
  // Tudo feito: a pessoa vê o último riscado e, ao abrir o app de novo, o cartão não volta, nem se ela desconectar algo.
  useEffect(() => {
    if (!finished) return;
    void api
      .put('/me/preferences', {
        widgetsConfig: { home_pref_first_steps_hidden: true, home_pref_first_steps_shown: false },
      })
      .catch(() => undefined);
  }, [finished]);

  if (!card || (finished && !started.has(person))) return null;
  const progress = `${card.done} de ${card.total} concluídos`;
  const closeMenu = () => isMobile && setOpenMobile(false);
  return (
    <>
      <section
        aria-labelledby="primeiros-passos-menu"
        data-slot="first-steps-card"
        className="group/steps mx-2 mt-2 mb-1 rounded-lg border border-primary/20 bg-primary/5 px-2 pt-2.5 pb-2 group-data-[collapsible=icon]:hidden"
      >
        <header className="flex h-6 items-center justify-between gap-2 pl-1.5">
          <h2
            id="primeiros-passos-menu"
            className="m-0 min-w-0 truncate text-sm font-semibold text-foreground"
          >
            <span aria-hidden>{finished ? '🎉' : '👋'} </span>
            <Link
              to={FIRST_STEPS_PATH}
              onClick={closeMenu}
              className="text-foreground no-underline hover:underline"
            >
              {finished ? 'Tudo pronto' : 'Primeiros passos'}
            </Link>
          </h2>
          <button
            type="button"
            aria-label="Ocultar os primeiros passos"
            title="Ocultar"
            onClick={() => hide(true)}
            className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-muted-foreground opacity-0 transition-opacity group-focus-within/steps:opacity-100 group-hover/steps:opacity-100 hover:bg-sidebar-accent hover:text-foreground pointer-coarse:opacity-100"
          >
            <Icon name="times" className="size-4!" aria-hidden />
          </button>
        </header>
        <Progress
          value={(card.done / card.total) * 100}
          aria-label={`Primeiros passos, ${progress}`}
          className="mx-1.5 mt-1.5 mb-2 w-auto bg-primary/15"
        />
        <ul className="m-0 list-none p-0">
          {card.steps.map(({ key, done }) => (
            <li key={key}>
              {done ? (
                <span className={cn(ROW, 'text-muted-foreground')}>
                  <Icon name="check-circle" className="size-4! shrink-0 text-primary" aria-hidden />
                  <span className="sr-only">Concluído: </span>
                  <s className="min-w-0 flex-1 truncate">{short(key)}</s>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => open(key)}
                  className={cn(ROW, 'cursor-pointer text-foreground hover:bg-sidebar-accent')}
                >
                  <span
                    aria-hidden
                    className="m-px size-3.5 shrink-0 rounded-full border-[1.5px] border-dashed border-muted-foreground"
                  />
                  <span className="min-w-0 flex-1 truncate">{short(key)}</span>
                  {key === 'cloud' &&
                    drives.map(({ service: { key: cloud, Icon: Logo } }) => <Logo key={cloud} size={14} />)}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
      <Tooltip side="right" content={`Primeiros passos: ${progress}`}>
        <Link
          to={FIRST_STEPS_PATH}
          data-slot="first-steps-compact"
          className="mx-auto mt-2 mb-1 hidden h-9 w-12 shrink-0 items-center justify-center rounded-sm border border-primary/20 bg-primary/5 text-primary hover:bg-primary/15 group-data-[collapsible=icon]:flex"
        >
          <Icon name="tasks" size="lg" aria-hidden />
          <span className="sr-only">Primeiros passos, {progress}</span>
        </Link>
      </Tooltip>
    </>
  );
}
