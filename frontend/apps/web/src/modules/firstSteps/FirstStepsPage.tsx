import type { ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Button, Icon, PageHeader, PageLoading, Panel } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { ErrorCard } from '@/components/ErrorCard';
import { usePerms } from '@/lib/auth';
import { useCaptainStatus } from '@/modules/captain/api';
import { useIaName } from '@/modules/captain/brand';
import type { DriveKey } from '@/modules/drive/formats';
import {
  useFirstStepsAvailable,
  useFirstStepsPage,
  useFirstStepsRefresh,
  useFirstStepsSummary,
  useHiddenPiece,
} from './api';
import { ConnectCloud } from './ConnectCloud';
import { GROUPS, STEPS, type ListStepKey } from './steps';
import { useOpenStep } from './useOpenStep';
import './firstSteps.css';

const ROW = 'flex min-h-14 items-center gap-4 px-6 py-3 max-sm:px-4';

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Panel as="section" aria-label={title} className="overflow-hidden rounded-2xl">
      <h2 className="m-0 px-6 pt-5 pb-2 font-heading text-base font-semibold text-foreground max-sm:px-4">
        {title}
      </h2>
      <ul className="m-0 list-none divide-y divide-border p-0">{children}</ul>
    </Panel>
  );
}

function StepRow({ step, done }: { step: ListStepKey; done: boolean }) {
  const { open } = useOpenStep();
  const { lead, strong, why, action, icon } = STEPS[step];
  return (
    <li className={cn(ROW, 'flex-wrap gap-y-2', done && 'text-muted-foreground')}>
      <span
        aria-hidden
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-full text-primary',
          !done && 'bg-primary/10',
        )}
      >
        <Icon name={done ? 'check-circle' : icon} size="lg" />
      </span>
      <div className="min-w-0 flex-[1_1_12rem]">
        <p className="m-0 text-sm">
          {done ? (
            <>
              <span className="sr-only">Concluído: </span>
              <s>
                {lead} <b className="font-semibold">{strong}</b>
              </s>
            </>
          ) : (
            <>
              {lead} <b className="font-semibold">{strong}</b>
            </>
          )}
        </p>
        {!done && <p className="m-0 text-xs leading-4 text-muted-foreground">{why}</p>}
      </div>
      {!done && (
        <Button
          variant="secondary"
          aria-label={`${action}: ${lead} ${strong}`}
          className="max-sm:ml-14"
          onClick={() => open(step)}
        >
          {action}
        </Button>
      )}
    </li>
  );
}

/** O que vem depois do básico: só o que a pessoa tem. */
function KeepExploring() {
  const perms = usePerms();
  const captain = useCaptainStatus().data;
  const ia = useIaName();
  const more = [
    {
      title: ia,
      text: 'Pergunte sobre os seus processos e peça minutas, resumos e prazos.',
      to: '/app/captain',
      on: !!captain?.available && captain.canUse !== false,
    },
    {
      title: 'Modelos de documentos',
      text: 'Contratos, procurações e petições preenchidos com os dados do cliente.',
      to: '/app/documents/templates',
      on: perms.feature('documents'),
    },
    {
      title: 'Kanban',
      text: 'As atividades da equipe em colunas, do que chegou ao que está pronto.',
      to: '/app/crm',
      on: true,
    },
    {
      title: 'Cálculos',
      text: 'Atualize débitos e calcule benefícios, com a memória pronta para juntar.',
      to: '/app/calculos',
      on: perms.feature('calculations'),
    },
    {
      title: 'Relatórios',
      text: 'Processos, atividades e resultados do escritório, para ver ou exportar.',
      to: '/app/reports',
      on: perms.feature('reports'),
    },
  ].filter(({ on }) => on);
  return (
    <Card title="Continue explorando">
      {more.map(({ title, text, to }) => (
        <li key={to}>
          <Link to={to} className={cn(ROW, 'text-foreground no-underline hover:bg-muted')}>
            <span className="min-w-0 flex-1">
              <b className="block text-sm font-semibold">{title}</b>
              <span className="block text-xs leading-4 text-muted-foreground">{text}</span>
            </span>
            <Icon name="angle-right" aria-hidden className="shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </Card>
  );
}

/**
 * Primeiros passos (docs/modulos/primeiros-passos.md): tudo o que vale a pena deixar pronto, numa coluna de leitura, com as
 * nuvens na frente. O app abre aqui enquanto nenhum foi começado (AppEntry.tsx). Cada passo se marca sozinho pela situação da
 * conta. Continua no menu do perfil depois de ocultado o cartão do menu lateral.
 */
export default function FirstStepsPage() {
  const available = useFirstStepsAvailable();
  const page = useFirstStepsPage(available);
  const [hidden, hide] = useHiddenPiece('first_steps');
  const card = useFirstStepsSummary(available).data?.card;
  useFirstStepsRefresh(available);
  if (!available) return <Navigate to="/app/workspace" replace />;
  if (page.isError && !page.data) return <ErrorCard error={page.error} onRetry={() => void page.refetch()} />;
  if (!page.data) return <PageLoading />;

  const { groups } = page.data;
  const finished = groups.every((group) => group.steps.every((step) => step.done));
  const clouds = (groups.find(({ key }) => key === 'connect')?.steps ?? []) as {
    key: DriveKey;
    done: boolean;
  }[];
  // O X do cartão o ocultou, e ainda há passo nele: só daqui ele volta.
  const canShow = hidden && !!card && card.done < card.total;
  return (
    <div className="mx-auto grid w-full max-w-[52rem] grid-cols-1 gap-4 py-4">
      <div className="flex items-start justify-between gap-4">
        <p
          aria-hidden
          data-wave={finished ? undefined : ''}
          className="first-steps-emoji m-0 w-fit text-[4.5rem] leading-none"
        >
          {finished ? '🎉' : '👋'}
        </p>
        <Button asChild variant="link">
          <Link to="/app/workspace">Ir para o app</Link>
        </Button>
      </div>
      <PageHeader
        className="mb-2"
        title={finished ? 'Tudo pronto!' : 'Primeiros passos'}
        subtitle={
          finished
            ? 'Você já tem o melhor do Orvya à mão.'
            : 'Alguns minutos agora, e o Orvya trabalha junto com o que você já usa. Cada passo se marca sozinho.'
        }
        actions={
          canShow && (
            <Button variant="ghost" onClick={() => hide(false)}>
              Mostrar no menu
            </Button>
          )
        }
      />
      {clouds.length > 0 && <ConnectCloud clouds={clouds} />}
      {groups
        .filter(({ key }) => key !== 'connect')
        .map(({ key, steps }) => (
          <Card key={key} title={GROUPS[key]}>
            {steps.map((step) => (
              <StepRow key={step.key} step={step.key as ListStepKey} done={step.done} />
            ))}
          </Card>
        ))}
      <KeepExploring />
    </div>
  );
}
