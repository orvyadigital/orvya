import type { ReactNode } from 'react';
import { Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';

/**
 * Os desenhos das janelas de conexão: dois aparelhos ou telas e, no meio, o que os liga. As peças montam os do WhatsApp
 * (modules/whatsapp/ConnectScene.tsx) e, no fim deste arquivo, os das outras integrações.
 */
export const Scene = ({ label, children }: { label: string; children: ReactNode }) => (
  <div role="img" aria-label={label} className="rounded-lg bg-primary/5 px-4 py-5">
    <div aria-hidden className="flex items-start justify-center gap-3">
      {children}
    </div>
  </div>
);

const Caption = ({ children }: { children: ReactNode }) => (
  <span className="flex h-4 max-w-full items-center gap-1 text-xs font-medium whitespace-nowrap text-muted-foreground">
    {children}
  </span>
);

export const Phone = ({ caption, children }: { caption: string; children: ReactNode }) => (
  <span className="flex shrink-0 flex-col items-center gap-2">
    <span className="flex h-28 w-16 flex-col overflow-hidden rounded-xl border-2 border-muted-foreground/40 bg-card">
      <span className="mx-auto mt-1 h-1 w-5 shrink-0 rounded-full bg-muted-foreground/40" />
      {children}
    </span>
    <Caption>{caption}</Caption>
  </span>
);

export const Screen = ({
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

/** O que liga os dois lados: o logo ou um ícone, num círculo sobre a linha tracejada. Em verde, no WhatsApp. */
export const Link = ({ green, children }: { green?: boolean; children: ReactNode }) => {
  const line = cn('h-0 flex-1 border-t-2 border-dashed', green ? 'border-whatsapp/60' : 'border-primary/40');
  return (
    <span className="flex h-28 max-w-24 min-w-10 flex-1 items-center">
      <span className={line} />
      <span
        className={cn(
          'grid size-9 shrink-0 place-items-center rounded-full border border-border bg-card [&_:is(svg,img,[data-symbol])]:size-5!',
          green ? 'text-whatsapp' : 'text-primary',
        )}
      >
        {children}
      </span>
      <span className={line} />
    </span>
  );
};

/** Listra no lugar de um texto. */
export const Line = ({ className }: { className: string }) => (
  <span className={cn('shrink-0 rounded-full bg-muted-foreground/20', className)} />
);

/** Balões de uma conversa: os enviados à direita, em cor. No aparelho do cliente, os lados se invertem. */
export const Bubbles = ({ client, green }: { client?: boolean; green?: boolean }) => (
  <span className="flex flex-1 flex-col justify-center gap-1.5 p-2">
    {['w-3/5', 'w-4/5', 'w-1/2'].map((width, n) => (
      <span
        key={width}
        className={cn(
          'h-2.5 rounded-full',
          width,
          (n % 2 === 1) !== !!client
            ? cn('self-end', green ? 'bg-whatsapp/50' : 'bg-primary/40')
            : 'self-start bg-muted-foreground/25',
        )}
      />
    ))}
  </span>
);

/** O logotipo do Orvya na cor do texto em volta. */
const OrvyaLogo = () => (
  <span className="inline-block aspect-[1037/302] h-3 bg-current mask-[url(/brand/orvya-logo.svg)] mask-contain mask-center mask-no-repeat" />
);

/** A tela do Orvya: o menu lateral, o cabeçalho (a pesquisa e, à direita, a equipe ou os botões) e o conteúdo. */
export const OrvyaScreen = ({
  before,
  team,
  children,
}: {
  before?: string;
  team?: boolean;
  children: ReactNode;
}) => (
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
      {children}
    </span>
  </Screen>
);

/** Uma janela do navegador, com os botões e o endereço no alto. */
export const BrowserWindow = ({ caption, children }: { caption: string; children: ReactNode }) => (
  <Screen caption={caption} className="flex-col">
    <span className="flex h-6 shrink-0 items-center gap-1 border-b border-border px-2">
      {[0, 1, 2].map((n) => (
        <Line key={n} className="size-1.5" />
      ))}
      <Line className="ml-1 h-2 flex-1" />
    </span>
    {children}
  </Screen>
);

/** Um formulário de entrada: o título, um campo e o botão. */
export const LoginForm = () => (
  <span className="flex flex-1 flex-col justify-center gap-2 px-4">
    <Line className="h-1.5 w-3/5" />
    <span className="h-4 rounded border border-border" />
    <span className="h-4 rounded bg-primary" />
  </span>
);

/** Linhas com um ícone antes: arquivos, cobranças. */
const Rows = ({ icon, className }: { icon: 'folder' | 'file-alt' | 'receipt'; className?: string }) => (
  <span className={cn('flex flex-1 flex-col justify-center gap-2 px-2.5', className)}>
    {['w-4/5', 'w-3/5', 'w-full'].map((width) => (
      <span key={width} className="flex items-center gap-1.5">
        <Icon name={icon} className="size-3.5! shrink-0 text-primary/60" />
        <span className="flex min-w-0 flex-1">
          <Line className={cn('h-1.5', width)} />
        </span>
      </span>
    ))}
  </span>
);

/** O mês de um calendário, com alguns dias marcados. */
const Month = () => (
  <span className="grid flex-1 grid-cols-5 content-center gap-1 px-2.5">
    {Array.from({ length: 20 }, (_, n) => (
      <span
        key={n}
        className={cn(
          'h-2.5 rounded-xs',
          [3, 7, 11, 16].includes(n) ? 'bg-primary/50' : 'bg-muted-foreground/15',
        )}
      />
    ))}
  </span>
);

interface SceneProps {
  /** O logo do serviço, no meio do desenho. */
  icon: ReactNode;
  name: string;
}

/** Google Drive, OneDrive, Dropbox e Box: as pastas da pessoa dentro do Orvya. */
export const FilesScene = ({ icon, name }: SceneProps) => (
  <Scene label={`Os arquivos do ${name} aparecem no Orvya.`}>
    <BrowserWindow caption={`Seu ${name}`}>
      <Rows icon="folder" />
    </BrowserWindow>
    <Link>{icon}</Link>
    <OrvyaScreen>
      <Rows icon="file-alt" />
    </OrvyaScreen>
  </Scene>
);

/** Claude e ChatGPT: a conta do serviço responde no chat do Orvya. */
export const ChatScene = ({ icon, name, team }: SceneProps & { team?: boolean }) => (
  <Scene label={`O ${name} responde no chat do Orvya.`}>
    <BrowserWindow caption={`Conta do ${name}`}>
      <span className="flex flex-1 flex-col items-center justify-center gap-2 [&_:is(svg,img)]:size-8!">
        {icon}
        <Line className="h-1.5 w-2/5" />
      </span>
    </BrowserWindow>
    <Link>
      <Icon name="exchange" />
    </Link>
    <OrvyaScreen team={team} before={team ? 'Equipe no' : undefined}>
      <Bubbles />
    </OrvyaScreen>
  </Scene>
);

/** Asaas e Efí Bank: a cobrança sai do Orvya e chega ao cliente. */
export const ChargesScene = ({ icon, name }: SceneProps) => (
  <Scene label={`A cobrança emitida no Orvya sai pelo ${name} e chega ao cliente.`}>
    <OrvyaScreen>
      <Rows icon="receipt" />
    </OrvyaScreen>
    <Link>{icon}</Link>
    <Phone caption="Cliente">
      <span className="flex flex-1 flex-col items-center justify-center gap-2 px-2 text-foreground/70">
        <Icon name="qrcode" className="size-9!" />
        <Line className="h-1.5 w-full" />
        <span className="h-3 w-full rounded bg-primary" />
      </span>
    </Phone>
  </Scene>
);

/** ODSign: o documento sai do Orvya e é assinado no celular. */
export const SignatureScene = ({ icon, name }: SceneProps) => (
  <Scene label={`O documento sai do Orvya pelo ${name} e é assinado no celular.`}>
    <OrvyaScreen>
      <Rows icon="file-alt" />
    </OrvyaScreen>
    <Link>{icon}</Link>
    <Phone caption="Quem assina">
      <span className="flex flex-1 flex-col justify-center gap-1.5 px-2">
        <Line className="h-1 w-full" />
        <Line className="h-1 w-4/5" />
        <Line className="h-1 w-full" />
        <span className="mt-1 grid h-8 place-items-center rounded border-2 border-dashed border-primary/40 text-primary">
          <Icon name="file-signature" className="size-5!" />
        </span>
      </span>
    </Phone>
  </Scene>
);

/** Google Agenda, Apple Calendar e Outlook: a agenda do Orvya também lá. */
export const CalendarScene = ({ icon, name }: SceneProps) => (
  <Scene label={`Os compromissos do Orvya aparecem no ${name}.`}>
    <OrvyaScreen>
      <Month />
    </OrvyaScreen>
    <Link>{icon}</Link>
    <BrowserWindow caption={name}>
      <Month />
    </BrowserWindow>
  </Scene>
);

/** Segunda etapa: o Orvya abre a janela do serviço, onde a pessoa entra e permite o acesso. */
export const WindowScene = ({ icon, name }: SceneProps) => (
  <Scene label={`O Orvya abre a janela do ${name}, onde você entra e permite o acesso.`}>
    <OrvyaScreen>
      <Rows icon="file-alt" />
    </OrvyaScreen>
    <Link>{icon}</Link>
    <BrowserWindow caption={`Janela do ${name}`}>
      <LoginForm />
    </BrowserWindow>
  </Scene>
);

/** Uma chave, um código ou um link copiado de uma tela para a outra. `out`: sai do Orvya. */
export const CopyScene = ({ icon, name, what, out }: SceneProps & { what: string; out?: boolean }) => {
  const field = (
    <span className="flex flex-1 flex-col justify-center gap-2 px-3">
      <Line className="h-1.5 w-1/2" />
      <span className="flex h-6 items-center gap-1.5 rounded border border-primary/50 px-1.5 text-primary">
        <Icon name={out ? 'link' : 'key'} className="size-3.5! shrink-0" />
        <Line className="h-1.5 w-3/5" />
      </span>
    </span>
  );
  const service = <BrowserWindow caption={name}>{field}</BrowserWindow>;
  const orvya = <OrvyaScreen>{field}</OrvyaScreen>;
  return (
    <Scene
      label={
        out ? `${what} sai do Orvya e vai para o ${name}.` : `${what} sai do ${name} e vai para o Orvya.`
      }
    >
      {out ? orvya : service}
      <Link>{icon}</Link>
      {out ? service : orvya}
    </Scene>
  );
};
