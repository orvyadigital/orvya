import type { ReactNode } from 'react';
import { usePerms } from '@/lib/auth';
import { useChatgptStatus } from '@/modules/captain/chatgpt/api';
import { ChatgptIcon } from '@/modules/captain/chatgpt/ChatgptIcon';
import { useClaudeConnection } from '@/modules/captain/claude/api';
import { ClaudeIcon } from '@/modules/captain/claude/ClaudeIcon';
import { DriveIcon } from '@/modules/drive/DriveIcon';
import { useDrive } from '@/modules/drive/DriveProvider';
import { useOdsignEnabled } from '@/modules/odsign/api';
import { OdsignSymbol } from '@/modules/odsign/OdsignSymbol';
import { CALENDARS, type CalendarKey } from '@/modules/profile/calendars';
import { useWhatsAppEnabled } from '@/modules/whatsapp/api';

export type IntegrationKey =
  'whatsapp' | 'odsign' | 'google-drive' | 'claude' | 'chatgpt' | 'asaas' | 'efi' | CalendarKey;

export interface Integration {
  key: IntegrationKey;
  label: string;
  /** Uma frase: no card e abaixo do título da página dela. */
  description: string;
  icon: ReactNode;
  /** Outros termos que levam a ela na pesquisa de configurações. */
  words?: string;
}

const CALENDAR_KEYS = Object.keys(CALENDARS) as CalendarKey[];

export const INTEGRATIONS_PATH = '/app/integrations';
export const integrationHref = (key: IntegrationKey) => `${INTEGRATIONS_PATH}/${key}`;

/** Logo oficial da marca (public/brand/integrations), só no tamanho do quadro. */
const Logo = ({ file, className = '' }: { file: string; className?: string }) => (
  <img src={`/brand/integrations/${file}`} alt="" className={`size-6 shrink-0 object-contain ${className}`} />
);

/** Integrações que a pessoa pode abrir: a página de cards e a pesquisa de configurações usam a mesma lista. */
export function useIntegrations(): Integration[] {
  const perms = usePerms();
  const drive = useDrive().enabled;
  const chatgpt = !!useChatgptStatus().data?.enabled;
  // Só administradores conectam a conta do Claude do escritório.
  const claude = !!useClaudeConnection().data?.enabled;
  const odsign = useOdsignEnabled();
  // Só administradores conectam números.
  const whatsapp = useWhatsAppEnabled() && perms.can('admin.access');
  const financial = perms.can('financial.access');
  const all: (Integration & { hidden?: boolean })[] = [
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      description: 'Os clientes conversam pelo WhatsApp e a equipe responde no CRM.',
      icon: <Logo file="whatsapp.svg" />,
      hidden: !whatsapp,
    },
    {
      key: 'odsign',
      label: 'ODSign',
      description: 'Assinatura eletrônica dos documentos do escritório.',
      icon: <OdsignSymbol />,
      hidden: !odsign,
    },
    {
      key: 'google-drive',
      label: 'Google Drive',
      description: 'Seus arquivos do Google Drive em todo o Orvya. Cada pessoa conecta a própria conta.',
      icon: <DriveIcon size={24} />,
      hidden: !drive,
    },
    {
      key: 'claude',
      label: 'Claude',
      description: 'O Orvya IA de toda a equipe pelo plano do Claude do escritório, sem gastar créditos.',
      icon: <ClaudeIcon size={24} />,
      words: 'anthropic inteligência artificial assinatura',
      hidden: !claude,
    },
    {
      key: 'chatgpt',
      label: 'ChatGPT',
      description:
        'Use a sua assinatura do ChatGPT no lugar do Orvya IA. Cada pessoa conecta a própria conta.',
      icon: <ChatgptIcon size={24} />,
      hidden: !chatgpt,
    },
    {
      key: 'asaas',
      label: 'Asaas',
      description: 'Boletos e Pix dos clientes pela conta do escritório no Asaas.',
      icon: <Logo file="asaas.ico" className="rounded-[4px]" />,
      words: 'cobranças credenciamento pagamento',
      hidden: !financial,
    },
    {
      key: 'efi',
      label: 'Efí Bank',
      description: 'Boletos e Pix dos clientes pela conta do escritório no Efí Bank.',
      icon: <Logo file="efi.png" className="rounded-[4px]" />,
      words: 'cobranças credenciamento pagamento gerencianet',
      hidden: !financial,
    },
    ...CALENDAR_KEYS.map((key) => ({
      key,
      label: CALENDARS[key].name,
      description: `Seus eventos, audiências e prazos do Orvya no ${CALENDARS[key].name}. As tarefas não entram.`,
      icon: CALENDARS[key].icon,
      words: 'agenda calendário ical',
    })),
  ];
  return all.filter((entry) => !entry.hidden);
}
