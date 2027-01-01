import type { ReactNode } from 'react';
import { Icon, IconSetProvider } from '@orvya/ui';
import type { ConnectionMode } from './api';
import { IntroScene } from './ConnectScene';
import { INTRO_ICONS, MODE_INTRO, type Fact } from './connectionModes';
import { WhatsAppLogo } from './WhatsAppLogo';

/** O título das etapas: o ícone da conexão e o nome dela, ou o texto da etapa. */
export const StageTitle = ({ mode, children }: { mode: ConnectionMode; children?: ReactNode }) => (
  <span className="flex items-center gap-3">
    <WhatsAppLogo mode={mode} />
    <span className="min-w-0">{children ?? MODE_INTRO[mode].title}</span>
  </span>
);

/** Em que etapa da conexão a pessoa está, à esquerda dos botões. */
export const StepMark = ({ step, total }: { step: number; total: number }) => (
  <span className="mr-auto text-xs text-muted-foreground">
    Etapa {step} de {total}
  </span>
);

/** O corpo das etapas (01/01/2027, pedido do dono): o desenho, uma frase e o conteúdo, com os ícones preenchidos. */
export const Stage = ({ scene, lead, children }: { scene: ReactNode; lead: string; children: ReactNode }) => (
  <IconSetProvider value={INTRO_ICONS}>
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

/** A primeira etapa: como a conexão funciona, para quem é, como se usa e quanto custa. Textos em connectionModes.ts. */
export function IntroBody({ mode }: { mode: ConnectionMode }) {
  const { lead, facts, risk } = MODE_INTRO[mode];
  return (
    <Stage scene={<IntroScene mode={mode} />} lead={lead}>
      <Facts facts={facts} />
      {risk && (
        <p className="m-0 flex items-start gap-2 text-sm">
          <Icon name="exclamation-triangle" className="mt-0.5 size-4! shrink-0 text-warning" aria-hidden />
          <span className="min-w-0 font-medium">{risk}</span>
        </p>
      )}
    </Stage>
  );
}
