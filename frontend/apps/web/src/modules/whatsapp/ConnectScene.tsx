import { Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import {
  BrowserWindow,
  Bubbles,
  Line,
  Link,
  LoginForm,
  OrvyaScreen,
  Phone,
  Scene,
  Screen,
} from '@/modules/connections/scenes';
import type { ConnectionMode } from './api';
import { MODE_INTRO } from './connectionModes';
import { WhatsAppLogo } from './WhatsAppLogo';

/** Etapa 1: o celular, a conexão e a tela do Orvya. */
export function IntroScene({ mode }: { mode: ConnectionMode }) {
  const { phone, link, before, label } = MODE_INTRO[mode].scene;
  const team = mode === 'CLOUD';
  return (
    <Scene label={label}>
      <Phone caption={phone}>
        <Bubbles green client={team} />
      </Phone>
      <Link green>{link === 'logo' ? <WhatsAppLogo mode={mode} /> : <Icon name={link} />}</Link>
      <OrvyaScreen before={before} team={team}>
        <Bubbles green />
      </OrvyaScreen>
    </Scene>
  );
}

/** Etapa 2 das conexões oficiais: a janela da Meta, aberta pelo Orvya ou, na coexistência, com o código que o celular lê. */
export function MetaScene({ phone }: { phone: boolean }) {
  return (
    <Scene
      label={
        phone
          ? 'O celular lê o código que aparece na janela da Meta.'
          : 'O Orvya abre a janela da Meta, onde o número é conectado.'
      }
    >
      {phone ? (
        <Phone caption="Seu celular">
          <span className="grid flex-1 place-items-center">
            <span className="grid size-10 place-items-center rounded-lg border-2 border-dashed border-whatsapp text-muted-foreground/60">
              <Icon name="qrcode" className="size-6!" />
            </span>
          </span>
        </Phone>
      ) : (
        <OrvyaScreen>
          <Bubbles green />
        </OrvyaScreen>
      )}
      <Link green>
        <WhatsAppLogo mode="CLOUD" />
      </Link>
      <BrowserWindow caption="Janela da Meta">
        {phone ? (
          <span className="grid flex-1 place-items-center text-foreground/70">
            <Icon name="qrcode" className="size-14!" />
          </span>
        ) : (
          <LoginForm />
        )}
      </BrowserWindow>
    </Scene>
  );
}

/** Etapa 2 do QR Code: o número protegido pelas boas práticas. */
export const CareScene = () => (
  <Scene label="O celular do escritório e a lista de boas práticas que protegem o número.">
    <Phone caption="Seu celular">
      <Bubbles green />
    </Phone>
    <Link green>
      <Icon name="shield-check" />
    </Link>
    <Screen caption="Boas práticas" className="flex-col justify-center gap-2 px-4">
      {['w-4/5', 'w-3/5', 'w-full', 'w-2/3'].map((width) => (
        <span key={width} className="flex items-center gap-2">
          <Icon name="check-circle" className="size-3.5! shrink-0 text-whatsapp" />
          <span className="flex min-w-0 flex-1">
            <Line className={cn('h-1.5', width)} />
          </span>
        </span>
      ))}
    </Screen>
  </Scene>
);
