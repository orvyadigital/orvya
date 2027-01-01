import { Icon, IconSetProvider } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import type { ConnectionMode } from './api';
import { INTRO_ICONS, MODE_INTRO } from './connectionModes';

/**
 * Ícones das conexões, todos em verde e sem fundo: o glifo oficial do WhatsApp (centro de marca da Meta) na API e o
 * balão aberto para o "+" na coexistência e para o código no QR Code (desenhos pedidos pelo dono).
 */
export function WhatsAppLogo({ mode, className }: { mode: ConnectionMode; className?: string }) {
  return (
    <img
      src={`/brand/integrations/${MODE_INTRO[mode].logo}.svg`}
      alt=""
      className={cn('size-7 shrink-0', className)}
    />
  );
}

/** O título da primeira etapa: o ícone da conexão e o nome dela. */
export const IntroTitle = ({ mode }: { mode: ConnectionMode }) => (
  <span className="flex items-center gap-3">
    <WhatsAppLogo mode={mode} />
    <span className="min-w-0">{MODE_INTRO[mode].title}</span>
  </span>
);

/** Em que etapa da conexão a pessoa está, à esquerda dos botões. */
export const StepMark = ({ step, total }: { step: number; total: number }) => (
  <span className="mr-auto text-xs text-muted-foreground">
    Etapa {step} de {total}
  </span>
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

/** O desenho da conexão: o celular, o que o liga e a tela do Orvya. */
function Scene({ mode }: { mode: ConnectionMode }) {
  const { phone, link, before, label } = MODE_INTRO[mode].scene;
  const team = mode === 'CLOUD';
  const caption = 'text-xs font-medium text-muted-foreground';
  return (
    <div role="img" aria-label={label} className="rounded-lg bg-primary/5 px-4 py-5">
      <div aria-hidden className="flex items-start justify-center gap-3">
        <span className="flex shrink-0 flex-col items-center gap-2">
          <span className="flex h-28 w-16 flex-col overflow-hidden rounded-xl border-2 border-muted-foreground/40 bg-card">
            <span className="mx-auto mt-1 h-1 w-5 rounded-full bg-muted-foreground/40" />
            <Bubbles client={team} />
          </span>
          <span className={caption}>{phone}</span>
        </span>
        <span className="flex h-28 max-w-24 min-w-10 flex-1 items-center">
          <span className="h-0 flex-1 border-t-2 border-dashed border-whatsapp/60" />
          <span className="grid size-9 shrink-0 place-items-center rounded-full border border-border bg-card text-whatsapp">
            {link === 'logo' ? (
              <WhatsAppLogo mode={mode} className="size-5" />
            ) : (
              <Icon name={link} className="size-5!" />
            )}
          </span>
          <span className="h-0 flex-1 border-t-2 border-dashed border-whatsapp/60" />
        </span>
        <span className="flex w-40 min-w-0 flex-col items-center gap-2">
          <span className="flex h-28 w-full overflow-hidden rounded-lg border-2 border-muted-foreground/40 bg-card">
            <span className="flex w-9 shrink-0 flex-col gap-2 border-r border-border bg-card px-1.5 py-2">
              <span className="mb-0.5 size-2.5 bg-primary mask-[url(/brand/orvya-symbol-white.svg)] mask-contain mask-center mask-no-repeat" />
              {['w-full', 'w-4/5', 'w-full', 'w-3/5', 'w-4/5'].map((width, n) => (
                <span key={n} className={cn('h-1 rounded-full bg-muted-foreground/20', width)} />
              ))}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              {/* O cabeçalho: a pesquisa e, à direita, a equipe ou os botões. */}
              <span className="flex h-6 shrink-0 items-center gap-1 border-b border-border px-2">
                <span className="mr-auto h-2 w-2/5 rounded-full bg-muted-foreground/20" />
                {[0, 1, 2].map((n) =>
                  team ? (
                    <span
                      key={n}
                      className="grid size-4 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"
                    >
                      <Icon name="user" className="size-2.5!" />
                    </span>
                  ) : (
                    <span key={n} className="size-2 shrink-0 rounded-full bg-muted-foreground/20" />
                  ),
                )}
              </span>
              <Bubbles />
            </span>
          </span>
          <span className={cn(caption, 'flex h-4 items-center gap-1')}>
            {before}
            <OrvyaLogo />
          </span>
        </span>
      </div>
    </div>
  );
}

/**
 * A primeira etapa da janela de conexão (01/01/2027, pedido do dono): o desenho, como funciona, para quem é, como se usa e
 * quanto custa. Os textos estão em connectionModes.ts.
 */
export function IntroBody({ mode }: { mode: ConnectionMode }) {
  const { lead, facts, risk } = MODE_INTRO[mode];
  return (
    <IconSetProvider value={INTRO_ICONS}>
      <div className="flex flex-col gap-5">
        <Scene mode={mode} />
        <p className="m-0 text-base font-medium">{lead}</p>
        <ul className="m-0 grid list-none gap-4 p-0 text-sm sm:grid-cols-2">
          {facts.map(({ icon, title, text }) => (
            <li key={title} className="flex items-start gap-3">
              <Icon name={icon} className="size-5! shrink-0 text-primary" aria-hidden />
              <span className="min-w-0">
                <strong className="block font-semibold">{title}</strong>
                <span className="text-muted-foreground">{text}</span>
              </span>
            </li>
          ))}
        </ul>
        {risk && (
          <p className="m-0 flex items-start gap-2 text-sm">
            <Icon name="exclamation-triangle" className="mt-0.5 size-4! shrink-0 text-warning" aria-hidden />
            <span className="min-w-0 font-medium">{risk}</span>
          </p>
        )}
      </div>
    </IconSetProvider>
  );
}
