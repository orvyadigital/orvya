import type { ReactNode } from 'react';
import { Icon } from '@orvya/ui';
import { Facts, Stage, StageTitle as Title } from '@/modules/connections/Stage';
import type { ConnectionMode } from './api';
import { IntroScene } from './ConnectScene';
import { MODE_INTRO } from './connectionModes';
import { WhatsAppLogo } from './WhatsAppLogo';

/** O título das etapas: o ícone da conexão e o nome dela, ou o texto da etapa. */
export const StageTitle = ({ mode, children }: { mode: ConnectionMode; children?: ReactNode }) => (
  <Title icon={<WhatsAppLogo mode={mode} />}>{children ?? MODE_INTRO[mode].title}</Title>
);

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
