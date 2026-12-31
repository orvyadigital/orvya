import type { ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Badge, Button, Card, PageHeader, PageLoading } from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { APP_NAV_ICONS } from '@/layouts/navIcons';
import { usePerms } from '@/lib/auth';
import { useCaptainStatus } from '@/modules/captain/api';
import { AssistantMark, useIaName } from '@/modules/captain/brand';
import { DRIVE_SERVICES } from '@/modules/drive/services';
import { AccessRow } from '@/modules/profile/AccessRow';
import {
  useFirstStepsAvailable,
  useFirstStepsPage,
  useFirstStepsRefresh,
  useFirstStepsSummary,
  useHiddenPiece,
} from './api';
import { ConnectServices } from './ConnectServices';
import { GROUPS, STEPS, type ListStepKey } from './steps';
import { useOpenStep } from './useOpenStep';
import './firstSteps.css';

/** Um assunto: o card do app com as linhas de Meu perfil. */
const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card title={title}>
    <ul className="m-0 flex list-none flex-col p-0">{children}</ul>
  </Card>
);

function StepRow({ step, done }: { step: ListStepKey; done: boolean }) {
  const { open } = useOpenStep();
  const { lead, strong, why, action, icon } = STEPS[step];
  const text = (
    <>
      {lead} <b className="font-semibold">{strong}</b>
    </>
  );
  return (
    <AccessRow
      icon={icon}
      value={done ? <s className="text-muted-foreground">{text}</s> : text}
      hint={done ? undefined : why}
      action={
        done ? (
          <Badge status tone="success">
            Concluído
          </Badge>
        ) : (
          <Button variant="outline" aria-label={`${action}: ${lead} ${strong}`} onClick={() => open(step)}>
            {action}
          </Button>
        )
      }
    />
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
      icon: null,
      on: !!captain?.available && captain.canUse !== false,
    },
    {
      title: 'Modelos de documentos',
      text: 'Contratos, procurações e petições preenchidos com os dados do cliente.',
      to: '/app/documents/templates',
      icon: APP_NAV_ICONS.documents,
      on: perms.feature('documents'),
    },
    {
      title: 'Kanban',
      text: 'As atividades da equipe em colunas, do que chegou ao que está pronto.',
      to: '/app/crm',
      icon: APP_NAV_ICONS.crm,
      on: true,
    },
    {
      title: 'Cálculos',
      text: 'Atualize débitos e calcule benefícios, com a memória pronta para juntar.',
      to: '/app/calculos',
      icon: APP_NAV_ICONS.calculations,
      on: perms.feature('calculations'),
    },
    {
      title: 'Relatórios',
      text: 'Processos, atividades e resultados do escritório, para ver ou exportar.',
      to: '/app/reports',
      icon: APP_NAV_ICONS.reports,
      on: perms.feature('reports'),
    },
  ].filter(({ on }) => on);
  return (
    <Group title="Continue explorando">
      {more.map(({ title, text, to, icon }) => (
        <AccessRow
          key={to}
          {...(icon ? { icon } : { logo: <AssistantMark size={20} engine="orvya" /> })}
          value={<b className="font-semibold">{title}</b>}
          hint={text}
          action={
            <Button asChild variant="outline">
              <Link to={to} aria-label={`Abrir ${title}`}>
                Abrir
              </Link>
            </Button>
          }
        />
      ))}
    </Group>
  );
}

/**
 * Primeiros passos (docs/modulos/primeiros-passos.md): tudo o que vale a pena deixar pronto, numa coluna de leitura, com as
 * conexões na frente e só com os componentes do app. O app abre aqui enquanto nenhum foi começado (AppEntry.tsx). Cada passo
 * se marca sozinho pela situação da conta. Continua no menu do perfil depois de ocultado o cartão do menu lateral.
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
  // Das nuvens, basta uma; o resto, tudo.
  const steps = groups.flatMap((group) => group.steps);
  const clouds = steps.filter(({ key }) => key in DRIVE_SERVICES);
  const finished =
    steps.every((step) => step.done || clouds.includes(step)) &&
    (!clouds.length || clouds.some((step) => step.done));
  // O X do cartão o ocultou, e ainda há passo nele: só daqui ele volta.
  const canShow = hidden && !!card && card.done < card.total;
  return (
    <div className="mx-auto grid w-full max-w-[52rem] grid-cols-1 gap-4 py-4">
      <PageHeader
        className="mb-2"
        title={
          <>
            {finished ? 'Tudo pronto!' : 'Primeiros passos'}{' '}
            <span
              aria-hidden
              data-wave={finished ? undefined : ''}
              className="first-steps-emoji inline-block"
            >
              {finished ? '🎉' : '👋'}
            </span>
          </>
        }
        subtitle={
          finished
            ? 'Você já tem o melhor do Orvya à mão.'
            : 'Alguns minutos agora, e o Orvya trabalha junto com o que você já usa. Cada passo se marca sozinho.'
        }
        actions={
          <>
            {canShow && (
              <Button variant="ghost" onClick={() => hide(false)}>
                Mostrar no menu
              </Button>
            )}
            <Button asChild variant="outline">
              <Link to="/app/workspace">Ir para o app</Link>
            </Button>
          </>
        }
      />
      <ConnectServices />
      {groups
        .filter(({ key }) => key !== 'connect')
        .map(({ key, steps }) => (
          <Group key={key} title={GROUPS[key]}>
            {steps.map((step) => (
              <StepRow key={step.key} step={step.key as ListStepKey} done={step.done} />
            ))}
          </Group>
        ))}
      <KeepExploring />
    </div>
  );
}
