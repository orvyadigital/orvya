import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Banner, Button, CopyButton, Modal, Skeleton, TextInput } from '@orvya/ui';
import { AppleCalendarIcon, GoogleCalendarIcon, OutlookIcon } from '@/components/CalendarBrandIcons';
import { ErrorCard } from '@/components/ErrorCard';
import { SettingsSection } from '@/components/SettingsSection';
import { api } from '@/lib/api';

export type CalendarKey = 'google-agenda' | 'apple-calendar' | 'outlook';
interface IcalLink {
  url: string;
  webcalUrl: string;
}
interface CalendarService {
  name: string;
  icon: ReactNode;
  hint: string;
  steps: { title: string; text: ReactNode }[];
  note: string;
}

/** Calendários que mostram a agenda do Orvya pelo link iCal da pessoa: em Meu perfil › Agenda e em Integrações. */
export const CALENDARS: Record<CalendarKey, CalendarService> = {
  'google-agenda': {
    name: 'Google Agenda',
    icon: <GoogleCalendarIcon />,
    hint: 'Somente leitura.',
    note: 'O Google atualiza a agenda periodicamente: os compromissos podem levar algumas horas para aparecer.',
    steps: [
      {
        title: 'Copie o link',
        text: (
          <>
            Ao lado do link da sua agenda, clique em <strong>Copiar</strong>.
          </>
        ),
      },
      {
        title: 'Abra o Google Agenda',
        text: (
          <>
            No computador, acesse <strong>calendar.google.com</strong>.
          </>
        ),
      },
      {
        title: 'Adicione pelo URL',
        text: (
          <>
            No menu lateral, ao lado de <strong>Outras agendas</strong>, clique em <strong>+</strong> e
            escolha <strong>Do URL</strong>.
          </>
        ),
      },
      {
        title: 'Cole e confirme',
        text: (
          <>
            Cole o link e clique em <strong>Adicionar agenda</strong>.
          </>
        ),
      },
    ],
  },
  'apple-calendar': {
    name: 'Apple Calendar',
    icon: <AppleCalendarIcon />,
    hint: 'No Mac, no iPhone e no iPad.',
    note: 'O Calendário atualiza a assinatura periodicamente.',
    steps: [
      {
        title: 'Abra no Calendário',
        text: (
          <>
            No Mac, no iPhone ou no iPad, clique em <strong>Adicionar ao Apple Calendar</strong>.
          </>
        ),
      },
      {
        title: 'Confirme a assinatura',
        text: (
          <>
            O Calendário pergunta se você quer assinar a agenda: clique em <strong>Assinar</strong>.
          </>
        ),
      },
      { title: 'Pronto', text: 'A agenda do Orvya passa a aparecer na lista de calendários.' },
    ],
  },
  outlook: {
    name: 'Outlook',
    icon: <OutlookIcon />,
    hint: 'No Outlook na web.',
    note: 'A Microsoft atualiza a agenda periodicamente: os compromissos podem levar algumas horas para aparecer.',
    steps: [
      {
        title: 'Abra o Outlook',
        text: (
          <>
            Clique em <strong>Adicionar ao Outlook</strong>: o Outlook na web abre em outra aba, já com o link
            da sua agenda.
          </>
        ),
      },
      { title: 'Entre na sua conta', text: 'Se for pedido, entre com a sua conta da Microsoft.' },
      { title: 'Confirme', text: 'Confirme a inclusão da agenda.' },
    ],
  },
};

const useIcal = () =>
  useQuery({
    queryKey: ['me', 'ical'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<IcalLink>('/me/ical-url', undefined, { signal }),
  });

const PrivateLink = () => (
  <Banner tone="gray">Não compartilhe este link: quem o tiver vê seus compromissos.</Banner>
);

/** A ação do calendário: copiar o link, no Google; abrir já com a agenda, na Apple e no Outlook. */
function CalendarAction({ calendar, link }: { calendar: CalendarKey; link?: IcalLink }) {
  if (calendar === 'google-agenda')
    return link ? (
      <div className="flex items-center gap-2 max-md:flex-col max-md:items-stretch [&>:first-child]:flex-1">
        <TextInput
          value={link.url}
          readOnly
          aria-label="Link do feed iCal"
          onFocus={(e) => e.target.select()}
        />
        <CopyButton variant="default" text={link.url} message="Link copiado." />
      </div>
    ) : (
      <Skeleton height={40} />
    );
  const open = () => {
    if (!link) return;
    if (calendar === 'apple-calendar') window.location.href = link.webcalUrl;
    else
      window.open(
        `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(link.url)}&name=${encodeURIComponent('Agenda Orvya')}`,
        '_blank',
        'noopener',
      );
  };
  return (
    <div>
      <Button variant="outline" disabled={!link} onClick={open}>
        Adicionar ao {CALENDARS[calendar].name}
      </Button>
    </div>
  );
}

/** Passos numerados em círculos ligados por uma linha, com o aviso final num quadro neutro. */
function CalendarSteps({ calendar }: { calendar: CalendarKey }) {
  const { steps, note } = CALENDARS[calendar];
  return (
    <div className="flex flex-col gap-5">
      <ol className="m-0 flex list-none flex-col p-0">
        {steps.map((step, index) => (
          <li key={step.title} className="relative flex gap-3 pb-5 last:pb-0">
            {/* Linha que liga um passo ao seguinte, do centro do círculo até o próximo. */}
            {index < steps.length - 1 && (
              <span
                aria-hidden
                className="absolute top-8 bottom-0 left-3.5 w-px -translate-x-1/2 bg-border"
              />
            )}
            <span
              aria-hidden
              className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary tabular-nums"
            >
              {index + 1}
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="text-sm font-medium text-foreground">
                <span className="sr-only">Passo {index + 1}: </span>
                {step.title}
              </div>
              <div className="text-sm text-muted-foreground [&_strong]:font-medium [&_strong]:text-foreground">
                {step.text}
              </div>
            </div>
          </li>
        ))}
      </ol>
      <Banner tone="gray">{note}</Banner>
    </div>
  );
}

/** Página de um calendário em Integrações: a ação e o passo a passo já aberto. */
export function CalendarSettings({ calendar }: { calendar: CalendarKey }) {
  const ical = useIcal();
  if (ical.isError) return <ErrorCard error={ical.error} onRetry={() => ical.refetch()} />;
  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <SettingsSection title="Sua agenda" description={CALENDARS[calendar].hint}>
        <div className="flex flex-col gap-4">
          <CalendarAction calendar={calendar} link={ical.data} />
          <PrivateLink />
        </div>
      </SettingsSection>
      <SettingsSection title="Passo a passo">
        <CalendarSteps calendar={calendar} />
      </SettingsSection>
    </div>
  );
}

/** Todos os calendários em linhas, com o "Passo a passo" num modal (Meu perfil › Agenda). */
export function CalendarList() {
  const ical = useIcal();
  if (ical.isError) return <ErrorCard error={ical.error} onRetry={() => ical.refetch()} />;
  return (
    <>
      <ul className="m-0 mb-5 flex list-none flex-col p-0">
        {(Object.keys(CALENDARS) as CalendarKey[]).map((key) => (
          <CalendarRow key={key} calendar={key} link={ical.data} />
        ))}
      </ul>
      <PrivateLink />
    </>
  );
}

function CalendarRow({ calendar, link }: { calendar: CalendarKey; link?: IcalLink }) {
  const { name, icon, hint } = CALENDARS[calendar];
  const [open, setOpen] = useState(false);
  return (
    <li className="flex gap-3 border-b border-border py-4 first:pt-0 last:border-b-0 last:pb-0">
      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center [&>svg]:size-6">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-foreground">{name}</div>
            <div className="text-xs text-muted-foreground">{hint}</div>
          </div>
          <Button variant="link" size="sm" onClick={() => setOpen(true)}>
            Passo a passo
          </Button>
        </div>
        <CalendarAction calendar={calendar} link={link} />
      </div>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="narrow"
        title={
          <span className="flex items-center gap-2 [&>svg]:size-5">
            {icon}
            {name}
          </span>
        }
        description={`Como ver a agenda do Orvya no ${name}.`}
        footer={<Button onClick={() => setOpen(false)}>Entendi</Button>}
      >
        <CalendarSteps calendar={calendar} />
      </Modal>
    </li>
  );
}
