import type { ReactNode } from 'react';
import { Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import type { ConnectionMode } from './api';
import { MODE_INTRO } from './connectionModes';
import { WhatsAppLogo } from './WhatsAppLogo';

/** Os desenhos das etapas da conexão: dois aparelhos ou telas e, no meio, o que os liga. */
const Scene = ({ label, children }: { label: string; children: ReactNode }) => (
  <div role="img" aria-label={label} className="rounded-lg bg-primary/5 px-4 py-5">
    <div aria-hidden className="flex items-start justify-center gap-3">
      {children}
    </div>
  </div>
);

const Caption = ({ children }: { children: ReactNode }) => (
  <span className="flex h-4 items-center gap-1 text-xs font-medium text-muted-foreground">{children}</span>
);

const Phone = ({ caption, children }: { caption: string; children: ReactNode }) => (
  <span className="flex shrink-0 flex-col items-center gap-2">
    <span className="flex h-28 w-16 flex-col overflow-hidden rounded-xl border-2 border-muted-foreground/40 bg-card">
      <span className="mx-auto mt-1 h-1 w-5 rounded-full bg-muted-foreground/40" />
      {children}
    </span>
    <Caption>{caption}</Caption>
  </span>
);

const Screen = ({
  caption,
  className,
  children,
}: {
  caption: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <span className="flex w-40 min-w-0 flex-col items-center gap-2">
    <span
      className={cn(
        'flex h-28 w-full overflow-hidden rounded-lg border-2 border-muted-foreground/40 bg-card',
        className,
      )}
    >
      {children}
    </span>
    <Caption>{caption}</Caption>
  </span>
);

const Link = ({ children }: { children: ReactNode }) => (
  <span className="flex h-28 max-w-24 min-w-10 flex-1 items-center">
    <span className="h-0 flex-1 border-t-2 border-dashed border-whatsapp/60" />
    <span className="grid size-9 shrink-0 place-items-center rounded-full border border-border bg-card text-whatsapp">
      {children}
    </span>
    <span className="h-0 flex-1 border-t-2 border-dashed border-whatsapp/60" />
  </span>
);

/** Listra no lugar de um texto. */
const Line = ({ className }: { className: string }) => (
  <span className={cn('shrink-0 rounded-full bg-muted-foreground/20', className)} />
);

/** Balões de uma conversa: os enviados à direita, em verde. No aparelho do cliente, os lados se invertem. */
const Bubbles = ({ client }: { client?: boolean }) => (
  <span className="flex flex-1 flex-col justify-center gap-1.5 p-2">
    {['w-3/5', 'w-4/5', 'w-1/2'].map((width, n) => (
      <span
        key={width}
        className={cn(
          'h-2.5 rounded-full',
          width,
          (n % 2 === 1) !== !!client ? 'self-end bg-whatsapp/50' : 'self-start bg-muted-foreground/25',
        )}
      />
    ))}
  </span>
);

/** O logotipo do Orvya na cor do texto em volta. */
const OrvyaLogo = () => (
  <span className="inline-block aspect-[1037/302] h-3 bg-current mask-[url(/brand/orvya-logo.svg)] mask-contain mask-center mask-no-repeat" />
);

/** A tela do Orvya: o menu lateral, o cabeçalho (a pesquisa e, à direita, a equipe ou os botões) e a conversa. */
const OrvyaScreen = ({ before, team }: { before?: string; team?: boolean }) => (
  <Screen
    caption={
      <>
        {before}
        <OrvyaLogo />
      </>
    }
  >
    <span className="flex w-9 shrink-0 flex-col gap-2 border-r border-border px-1.5 py-2">
      <span className="mb-0.5 size-2.5 bg-primary mask-[url(/brand/orvya-symbol-white.svg)] mask-contain mask-center mask-no-repeat" />
      {['w-full', 'w-4/5', 'w-full', 'w-3/5', 'w-4/5'].map((width, n) => (
        <Line key={n} className={cn('h-1', width)} />
      ))}
    </span>
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="flex h-6 shrink-0 items-center gap-1 border-b border-border px-2">
        <Line className="mr-auto h-2 w-2/5" />
        {[0, 1, 2].map((n) =>
          team ? (
            <span
              key={n}
              className="grid size-4 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"
            >
              <Icon name="user" className="size-2.5!" />
            </span>
          ) : (
            <Line key={n} className="size-2" />
          ),
        )}
      </span>
      <Bubbles />
    </span>
  </Screen>
);

/** Etapa 1: o celular, a conexão e a tela do Orvya. */
export function IntroScene({ mode }: { mode: ConnectionMode }) {
  const { phone, link, before, label } = MODE_INTRO[mode].scene;
  const team = mode === 'CLOUD';
  return (
    <Scene label={label}>
      <Phone caption={phone}>
        <Bubbles client={team} />
      </Phone>
      <Link>
        {link === 'logo' ? (
          <WhatsAppLogo mode={mode} className="size-5" />
        ) : (
          <Icon name={link} className="size-5!" />
        )}
      </Link>
      <OrvyaScreen before={before} team={team} />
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
        <OrvyaScreen />
      )}
      <Link>
        <WhatsAppLogo mode="CLOUD" className="size-5" />
      </Link>
      <Screen caption="Janela da Meta" className="flex-col">
        <span className="flex h-6 shrink-0 items-center gap-1 border-b border-border px-2">
          {[0, 1, 2].map((n) => (
            <Line key={n} className="size-1.5" />
          ))}
          <Line className="ml-1 h-2 flex-1" />
        </span>
        {phone ? (
          <span className="grid flex-1 place-items-center text-foreground/70">
            <Icon name="qrcode" className="size-14!" />
          </span>
        ) : (
          <span className="flex flex-1 flex-col justify-center gap-2 px-4">
            <Line className="h-1.5 w-3/5" />
            <span className="h-4 rounded border border-border" />
            <span className="h-4 rounded bg-primary" />
          </span>
        )}
      </Screen>
    </Scene>
  );
}

/** Etapa 2 do QR Code: o número protegido pelas boas práticas. */
export const CareScene = () => (
  <Scene label="O celular do escritório e a lista de boas práticas que protegem o número.">
    <Phone caption="Seu celular">
      <Bubbles />
    </Phone>
    <Link>
      <Icon name="shield-check" className="size-5!" />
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
