import type { ReactNode } from 'react';
import { BrandIcon } from '@/components/BrandIcon';
import { usePerms } from '@/lib/auth';
import { useCaptainStatus } from '@/modules/captain/api';
import { ChatgptIcon } from '@/modules/captain/chatgpt/ChatgptIcon';
import { ClaudeIcon } from '@/modules/captain/claude/ClaudeIcon';
import { useDrives } from '@/modules/drive/DriveProvider';
import type { DriveKey } from '@/modules/drive/formats';
import { useOdsignEnabled } from '@/modules/odsign/api';
import { OdsignSymbol } from '@/modules/odsign/OdsignSymbol';
import { CALENDARS, type CalendarKey } from '@/modules/profile/calendars';
import { useWhatsAppEnabled } from '@/modules/whatsapp/api';
import { useIaName } from '@/modules/captain/brand';

export type IntegrationKey =
  | 'whatsapp'
  | 'odsign'
  | DriveKey
  | 'claude'
  | 'chatgpt'
  | 'asaas'
  | 'efi'
  | CalendarKey;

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

/** Integrações que a pessoa pode abrir: a página de cards e a pesquisa de configurações usam a mesma lista. */
export function useIntegrations(): Integration[] {
  const ia = useIaName();
  const perms = usePerms();
  const drives = useDrives();
  const captain = useCaptainStatus().data;
  const odsign = useOdsignEnabled();
  // Só administradores conectam números.
  const whatsapp = useWhatsAppEnabled() && perms.can('admin.access');
  const financial = perms.can('financial.access');
  const all: (Integration & { hidden?: boolean })[] = [
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      description: 'Os clientes conversam pelo WhatsApp e a equipe responde no CRM.',
      icon: <BrandIcon file="whatsapp.svg" size={24} />,
      hidden: !whatsapp,
    },
    {
      key: 'odsign',
      label: 'ODSign',
      description: 'Assinatura eletrônica dos documentos do escritório.',
      icon: <OdsignSymbol />,
      hidden: !odsign,
    },
    ...drives.map(({ service: { key, name, Icon } }) => ({
      key,
      label: name,
      description: `Seus arquivos do ${name} em todo o Orvya. Cada pessoa conecta a própria conta.`,
      icon: <Icon size={24} />,
      words: key === 'onedrive' ? 'microsoft 365 office arquivos nuvem' : 'arquivos nuvem',
    })),
    {
      key: 'claude',
      label: 'Claude',
      description: 'O Orvya IA de toda a equipe pelo plano do Claude do escritório, sem gastar créditos.',
      icon: <ClaudeIcon size={24} />,
      words: 'anthropic inteligência artificial assinatura',
      // Só administradores conectam a conta do escritório.
      hidden: !captain?.available || !perms.can('admin.access'),
    },
    {
      key: 'chatgpt',
      label: 'ChatGPT',
      description:
        `Use a sua assinatura do ChatGPT no lugar do ${ia}. Cada pessoa conecta a própria conta.`,
      icon: <ChatgptIcon size={24} />,
      hidden: !captain?.chatgptEnabled,
    },
    {
      key: 'asaas',
      label: 'Asaas',
      description: 'Boletos e Pix dos clientes pela conta do escritório no Asaas.',
      icon: <BrandIcon file="asaas.ico" size={24} className="rounded-[4px]" />,
      words: 'cobranças credenciamento pagamento',
      hidden: !financial,
    },
    {
      key: 'efi',
      label: 'Efí Bank',
      description: 'Boletos e Pix dos clientes pela conta do escritório no Efí Bank.',
      icon: <BrandIcon file="efi.png" size={24} className="rounded-[4px]" />,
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
