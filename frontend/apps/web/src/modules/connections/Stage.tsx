import type { ReactNode } from 'react';
import { Icon, IconSetProvider, type IconName } from '@orvya/ui';
import { STAGE_ICONS } from './stageIcons';

/** Um bloco das etapas: ícone, título e texto. */
export interface Fact {
  icon: IconName;
  title: string;
  text: ReactNode;
}

/** O título das etapas: o ícone da conexão e o nome dela, ou o texto da etapa. */
export const StageTitle = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <span className="flex items-center gap-3">
    <span aria-hidden className="grid shrink-0 place-items-center [&_:is(svg,img,[data-symbol])]:size-7!">
      {icon}
    </span>
    <span className="min-w-0">{children}</span>
  </span>
);

/** Em que etapa da conexão a pessoa está, à esquerda dos botões. */
export const StepMark = ({ step, total }: { step: number; total: number }) => (
  <span className="mr-auto text-xs text-muted-foreground">
    Etapa {step} de {total}
  </span>
);

/** O corpo das etapas (01/01/2027, pedido do dono): o desenho, uma frase e o conteúdo, com os ícones preenchidos. */
export const Stage = ({
  scene,
  lead,
  children,
}: {
  scene: ReactNode;
  lead: ReactNode;
  children?: ReactNode;
}) => (
  <IconSetProvider value={STAGE_ICONS}>
    <div className="flex flex-col gap-5">
      {scene}
      <p className="m-0 text-base font-medium">{lead}</p>
      {children}
    </div>
  </IconSetProvider>
);

/** Blocos curtos, em duas colunas: ícone, título e texto. Com `ordered`, são passos numerados. */
export function Facts({ facts, label, ordered }: { facts: Fact[]; label?: string; ordered?: boolean }) {
  const List = ordered ? 'ol' : 'ul';
  return (
    <List aria-label={label} className="m-0 grid list-none gap-4 p-0 text-sm sm:grid-cols-2">
      {facts.map(({ icon, title, text }, n) => (
        <li key={title} className="flex items-start gap-3">
          <Icon name={icon} className="size-5! shrink-0 text-primary" aria-hidden />
          <span className="min-w-0">
            <strong className="block font-semibold">{ordered ? `${n + 1}. ${title}` : title}</strong>
            <span className="text-muted-foreground">{text}</span>
          </span>
        </li>
      ))}
    </List>
  );
}
