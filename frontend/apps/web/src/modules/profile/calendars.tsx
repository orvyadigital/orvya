import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Banner, Button, CopyButton, Skeleton, TextInput } from '@orvya/ui';
import { AppleCalendarIcon, GoogleCalendarIcon, OutlookIcon } from '@/components/CalendarBrandIcons';
import { ErrorCard } from '@/components/ErrorCard';
import { SettingsSection } from '@/components/SettingsSection';
import { api } from '@/lib/api';
import { ConnectDialog, type ConnectGuide, type ConnectPhase } from '@/modules/connections/ConnectDialog';
import { CalendarScene, CopyScene } from '@/modules/connections/scenes';
import type { Fact } from '@/modules/connections/Stage';

export type CalendarKey = 'google-agenda' | 'apple-calendar' | 'outlook';
interface IcalLink {
  url: string;
  webcalUrl: string;
}
interface CalendarService {
  name: string;
  icon: ReactNode;
  hint: string;
  steps: Fact[];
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
        icon: 'copy',
        title: 'Copie o link',
        text: (
          <>
            No campo abaixo, clique em <strong>Copiar</strong>.
          </>
        ),
      },
      {
        icon: 'external-link',
        title: 'Abra o Google Agenda',
        text: (
          <>
            No computador, acesse <strong>calendar.google.com</strong>.
          </>
        ),
      },
      {
        icon: 'link',
        title: 'Adicione pelo URL',
        text: (
          <>
            No menu lateral, ao lado de <strong>Outras agendas</strong>, clique em <strong>+</strong> e
            escolha <strong>Do URL</strong>.
          </>
        ),
      },
      {
        icon: 'paste',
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
        icon: 'external-link',
        title: 'Abra no Calendário',
        text: (
          <>
            No Mac, no iPhone ou no iPad, clique em <strong>Adicionar ao Apple Calendar</strong>.
          </>
        ),
      },
      {
        icon: 'check-circle',
        title: 'Confirme a assinatura',
        text: (
          <>
            O Calendário pergunta se você quer assinar a agenda: clique em <strong>Assinar</strong>.
          </>
        ),
      },
      {
        icon: 'calendar-alt',
        title: 'Pronto',
        text: 'A agenda do Orvya passa a aparecer na lista de calendários.',
      },
    ],
  },
  outlook: {
    name: 'Outlook',
    icon: <OutlookIcon />,
    hint: 'No Outlook na web.',
    note: 'A Microsoft atualiza a agenda periodicamente: os compromissos podem levar algumas horas para aparecer.',
    steps: [
      {
        icon: 'external-link',
        title: 'Abra o Outlook',
        text: (
          <>
            Clique em <strong>Adicionar ao Outlook</strong>: o Outlook na web abre em outra aba, já com o link
            da sua agenda.
          </>
        ),
      },
      {
        icon: 'circle-user',
        title: 'Entre na sua conta',
        text: 'Se for pedido, entre com a sua conta da Microsoft.',
      },
      { icon: 'check-circle', title: 'Confirme', text: 'Confirme a inclusão da agenda.' },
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

/** Abre o calendário já com a agenda do Orvya, na Apple e no Outlook. No Google, a pessoa cola o link. */
function openCalendar(calendar: CalendarKey, link: IcalLink) {
  if (calendar === 'apple-calendar') window.location.href = link.webcalUrl;
  else
    window.open(
      `https://outlook.live.com/calendar/0/addfromweb?url=${encodeURIComponent(link.url)}&name=${encodeURIComponent('Agenda Orvya')}`,
      '_blank',
      'noopener',
    );
}

const calendarGuide = ({ name, icon, note, steps }: CalendarService, byLink: boolean): ConnectGuide => ({
  name,
  icon,
  intro: {
    scene: <CalendarScene icon={icon} name={name} />,
    lead: `A sua agenda do Orvya no ${name}.`,
    facts: [
      {
        icon: 'calendar-alt',
        title: 'O que aparece',
        text: 'Seus eventos, audiências e prazos. As tarefas não entram.',
      },
      {
        icon: 'eye',
        title: 'Somente leitura',
        text: `Você vê a agenda no ${name} e faz as mudanças no Orvya.`,
      },
      { icon: 'clock', title: 'Atualização', text: note },
      { icon: 'user', title: 'Só para você', text: 'O link é pessoal: quem o tiver vê seus compromissos.' },
    ],
  },
  steps: {
    scene: <CopyScene out icon={icon} name={name} what="O link da agenda" />,
    lead: byLink ? `Copie o link da agenda e cole no ${name}.` : `O ${name} abre já com a agenda do Orvya.`,
    facts: steps,
  },
});

/** A janela que leva a agenda do Orvya a um calendário: a apresentação e os passos, com o link ou o botão que o abre. */
export function CalendarConnectModal({ calendar, onClose }: { calendar: CalendarKey; onClose: () => void }) {
  const ical = useIcal();
  const [phase, setPhase] = useState<ConnectPhase>('intro');
  const link = ical.data;
  const byLink = calendar === 'google-agenda';
  return (
    <ConnectDialog
      guide={calendarGuide(CALENDARS[calendar], byLink)}
      phase={phase}
      onPhase={setPhase}
      onClose={onClose}
      launch={{
        label: byLink ? 'Concluir' : `Adicionar ao ${CALENDARS[calendar].name}`,
        disabled: !link,
        run: () => {
          if (link && !byLink) openCalendar(calendar, link);
          onClose();
        },
      }}
    >
      {ical.isError ? (
        <ErrorCard error={ical.error} onRetry={() => ical.refetch()} />
      ) : (
        byLink &&
        (link ? (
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
        ))
      )}
      <PrivateLink />
    </ConnectDialog>
  );
}

/** Página de um calendário em Integrações. */
export function CalendarSettings({ calendar }: { calendar: CalendarKey }) {
  const [open, setOpen] = useState(false);
  const { name, hint } = CALENDARS[calendar];
  return (
    <div className="flex max-w-2xl flex-col gap-8">
      <SettingsSection title="Sua agenda" description={hint}>
        <div className="flex flex-col items-start gap-4">
          <Button onClick={() => setOpen(true)}>Conectar ao {name}</Button>
          <PrivateLink />
        </div>
      </SettingsSection>
      {open && <CalendarConnectModal calendar={calendar} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** Todos os calendários em linhas, cada um com a própria janela de conexão (Meu perfil › Agenda). */
export function CalendarList() {
  const [open, setOpen] = useState<CalendarKey | null>(null);
  return (
    <>
      <ul className="m-0 mb-5 flex list-none flex-col p-0">
        {(Object.keys(CALENDARS) as CalendarKey[]).map((key) => (
          <CalendarRow key={key} calendar={key} onConnect={() => setOpen(key)} />
        ))}
      </ul>
      <PrivateLink />
      {open && <CalendarConnectModal calendar={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function CalendarRow({ calendar, onConnect }: { calendar: CalendarKey; onConnect: () => void }) {
  const { name, icon, hint } = CALENDARS[calendar];
  return (
    <li className="flex items-center gap-3 border-b border-border py-4 first:pt-0 last:border-b-0 last:pb-0">
      <span aria-hidden className="flex size-9 shrink-0 items-center justify-center [&>svg]:size-6">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-foreground">{name}</div>
        <div className="text-xs text-muted-foreground">{hint}</div>
      </div>
      <Button variant="outline" aria-label={`Conectar ao ${name}`} onClick={onConnect}>
        Conectar
      </Button>
    </li>
  );
}
