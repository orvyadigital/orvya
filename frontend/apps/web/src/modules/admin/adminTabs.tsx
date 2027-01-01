import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import type { ActivityTitleType } from '@orvya/shared';
import { Icon, type IconName, type TabSection } from '@orvya/ui';
import { useMe, usePerms } from '@/lib/auth';
import { useCaptainStatus } from '@/modules/captain/api';
import {
  CAPTAIN_CONFIG_SECTIONS,
  KNOWLEDGE_SECTIONS,
  captainConfigHref,
} from '@/modules/captain/configLinks';
import { ClaudeIcon } from '@/modules/captain/claude/ClaudeIcon';
import { INTEGRATIONS_PATH, integrationHref, useIntegrations } from '@/modules/integrations/catalog';
import { useIaName } from '@/modules/captain/brand';
import { useWhatsAppEnabled } from '@/modules/whatsapp/api';

/** Tabelas de títulos (Configurações › Tabelas): rótulo, ícone e endereço de cada uma. */
export const TABLE_SECTIONS: {
  type: ActivityTitleType;
  slug: string;
  label: string;
  icon: IconName;
}[] = [
  { type: 'TASK', slug: 'tasks', label: 'Tarefas', icon: 'tasks' },
  { type: 'EVENT', slug: 'events', label: 'Eventos', icon: 'calendar-alt' },
  { type: 'DEADLINE', slug: 'deadlines', label: 'Prazos', icon: 'clock' },
  { type: 'HEARING', slug: 'hearings', label: 'Audiências', icon: 'gavel' },
];

/**
 * Seções dentro de cada parte das configurações (Acesso, Orvya IA, Tabelas): lista ao lado do item do menu ou,
 * em tela estreita, o menu da aba (TabSectionMenu). A seção aberta vem do endereço.
 */
function useAdminSections(): Partial<Record<AdminTabKey, TabSection[]>> {
  const { pathname, search } = useLocation();
  const me = useMe();
  const portal = me.features?.customerPortal !== false;
  const clients = new URLSearchParams(search).get('section') === 'clients';
  const at = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  const link = (to: string) => ({ to, active: at(to) });
  return {
    access: [
      {
        key: 'users',
        label: 'Usuários',
        icon: <Icon name="users" />,
        to: '/app/config/access',
        active: at('/app/config/access') && !clients,
      },
      {
        key: 'clients',
        label: 'Clientes',
        icon: <Icon name="address-book" />,
        to: '/app/config/access?section=clients',
        active: at('/app/config/access') && clients,
        hidden: !portal,
      },
    ],
    captain: [
      ...CAPTAIN_CONFIG_SECTIONS.filter((item) => item.key !== 'assistant').map((item) => ({
        key: item.key,
        label: item.label,
        icon: <Icon name={item.icon} />,
        ...link(captainConfigHref(item.key)),
      })),
      ...KNOWLEDGE_SECTIONS.map((item, index) => ({
        key: `assistant/${item.key}`,
        label: item.label,
        ...link(captainConfigHref('assistant', item.key)),
        divider: index === 0,
      })),
    ],
    tables: TABLE_SECTIONS.map((item) => ({
      key: item.slug,
      label: item.label,
      icon: <Icon name={item.icon} />,
      to: `/app/config/tables/${item.slug}`,
      // Sem tabela no endereço, a página abre em Eventos.
      active:
        at(`/app/config/tables/${item.slug}`) ||
        (item.slug === 'events' && pathname === '/app/config/tables'),
    })),
  };
}

export type AdminTabKey =
  | 'profile'
  | 'notifications'
  | 'office'
  | 'teams'
  | 'access'
  | 'publications'
  | 'templates'
  | 'integrations'
  | 'workflows'
  | 'tables'
  | 'tags'
  | 'messages'
  | 'holidays'
  | 'plan'
  | 'captain';

/**
 * Partes que ficam em outros módulos: a página do módulo usa a mesma moldura das configurações (AdminLayout).
 * `publications` não aparece mais no menu (a entrada é a engrenagem em Publicações), mas o link antigo segue redirecionando.
 */
export const ADMIN_TAB_LINKS: Partial<Record<AdminTabKey, string>> = {
  profile: '/app/profile/identification',
  notifications: '/app/profile/notifications',
  publications: '/app/publications/settings',
  templates: '/app/documents/templates',
  integrations: INTEGRATIONS_PATH,
  workflows: '/app/workflows',
  plan: '/app/plan',
};

/** Grupos do menu (31/12/2026, no lugar da lista única): primeiro o que vale só para a pessoa, depois o do escritório. */
const GROUPS = {
  me: 'Suas preferências',
  account: 'Conta',
  tools: 'Ferramentas',
  records: 'Modelos e cadastros',
} as const;

export interface AdminTabItem {
  key: AdminTabKey;
  group: keyof typeof GROUPS;
  groupLabel: string;
  label: string;
  /** Explicação abaixo do título da página. Sem ela, a página tem o próprio título. */
  description?: string;
  icon: ReactNode;
  hidden?: boolean;
  sectionMenu?: TabSection[];
  /** O que há dentro dela, fora do menu mas achado pela pesquisa: seções (`#id` do SettingsSection) ou páginas dos cards. */
  pages?: { key: string; label: string; to: string; words?: string }[];
}

export function useAdminTabItems(): AdminTabItem[] {
  const ia = useIaName();
  const perms = usePerms();
  const admin = perms.can('admin.access');
  const captain = useCaptainStatus(admin);
  const sections = useAdminSections();
  const integrations = useIntegrations();
  const whatsapp = useWhatsAppEnabled();
  const items: Omit<AdminTabItem, 'groupLabel' | 'sectionMenu'>[] = [
    {
      key: 'profile',
      group: 'me',
      label: 'Meu perfil',
      description: 'Estas preferências valem só para você.',
      icon: <Icon name="circle-user" />,
      pages: [
        {
          key: 'perfil',
          label: 'Nome e foto',
          to: '/app/profile/identification#perfil',
          words: 'avatar imagem',
        },
        {
          key: 'acesso',
          label: 'E-mail, celular e senha',
          to: '/app/profile/identification#acesso',
          words: 'telefone segurança acesso login',
        },
        {
          key: 'contas',
          label: 'Contas Google e Microsoft e ID Apple',
          to: '/app/profile/identification#acesso',
          words: 'entrar login conectar segurança',
        },
        {
          key: 'anuncios',
          label: 'Medição de anúncios',
          to: '/app/profile/identification#anuncios',
          words: 'privacidade dados',
        },
        { key: 'fuso', label: 'Fuso horário', to: '/app/profile/calendar#fuso', words: 'hora região' },
        {
          key: 'calendarios',
          label: 'Google Agenda, Apple Calendar e Outlook',
          to: '/app/profile/calendar#calendarios',
          words: 'calendário sincronizar link ical',
        },
      ],
    },
    {
      key: 'notifications',
      group: 'me',
      label: 'Notificações',
      description: 'Escolha o que avisar e por onde. Estas preferências valem só para você.',
      icon: <Icon name="bell" />,
      pages: [
        {
          key: 'avisos',
          label: 'Avisos por e-mail e na área de notificações',
          to: '/app/profile/notifications',
          words: 'alertas andamentos publicações tarefas financeiro resumo diário frequência',
        },
      ],
    },
    {
      key: 'office',
      group: 'account',
      label: 'Escritório',
      description: 'Os dados que saem nos documentos e a limpeza da conta.',
      icon: <Icon name="building" />,
      pages: [
        {
          key: 'dados',
          label: 'Logotipo e dados do escritório',
          to: '/app/config/office#dados',
          words: 'cnpj cpf endereço telefone oab ccm site área de atuação',
        },
        {
          key: 'recesso',
          label: 'Prazos no fim do ano',
          to: '/app/config/office#dados',
          words: 'recesso suspensão',
        },
        {
          key: 'perigo',
          label: 'Limpar os dados da conta',
          to: '/app/config/office#perigo',
          words: 'zona de perigo excluir apagar financeiro',
        },
      ],
    },
    {
      key: 'teams',
      group: 'account',
      label: 'Equipe',
      description: 'Equipes para dividir o trabalho e restringir o acesso aos processos.',
      icon: <Icon name="users" />,
    },
    { key: 'access', group: 'account', label: 'Acesso', icon: <Icon name="lock" /> },
    {
      key: 'plan',
      group: 'account',
      label: 'Plano de uso',
      icon: <Icon name="credit-card" />,
      hidden: !perms.can('plan.manage'),
      pages: [
        {
          key: 'assinatura',
          label: 'Assinatura, faturas e forma de pagamento',
          to: '/app/plan',
          words: 'cartão boleto pix cobrança',
        },
      ],
    },
    {
      key: 'integrations',
      group: 'tools',
      label: 'Integrações',
      description: 'Conecte o Orvya aos serviços que o escritório já usa.',
      icon: <Icon name="plugs" />,
      pages: integrations.map(({ key, label, words }) => ({ key, label, words, to: integrationHref(key) })),
    },
    {
      key: 'captain',
      group: 'tools',
      label: ia,
      icon: captain.data?.claude ? <ClaudeIcon /> : <Icon name="captain" />,
      hidden: !captain.data?.available,
    },
    {
      key: 'workflows',
      group: 'tools',
      label: 'Workflows',
      description: 'Listas de atividades predefinidas, criadas de uma vez.',
      icon: <Icon name="sitemap" />,
      hidden: !perms.feature('workflows'),
    },
    {
      key: 'templates',
      group: 'records',
      label: 'Modelos de documento',
      description: 'Documentos em Word preenchidos com os dados do cliente e do processo.',
      icon: <Icon name="file-alt" />,
    },
    {
      key: 'messages',
      group: 'records',
      label: 'Respostas rápidas',
      description: 'Textos prontos para as conversas do WhatsApp, com variáveis como {{cliente.nome}}.',
      icon: <Icon name="comments" />,
      hidden: !whatsapp,
    },
    { key: 'tables', group: 'records', label: 'Tabelas', icon: <Icon name="table" /> },
    {
      key: 'tags',
      group: 'records',
      label: 'Etiquetas',
      description: 'Organize contatos, processos e atendimentos. Aplique na ficha ou em lote, pela lista.',
      icon: <Icon name="tag" />,
    },
    {
      key: 'holidays',
      group: 'records',
      label: 'Feriados',
      description: 'Os dias que a sugestão de prazos e os workflows pulam.',
      icon: <Icon name="calendar-alt" />,
    },
  ];
  return items.map((item) => ({
    ...item,
    groupLabel: GROUPS[item.group],
    sectionMenu: sections[item.key],
    hidden: item.hidden || (item.group !== 'me' && !admin),
  }));
}

export const tabHref = (key: AdminTabKey) => ADMIN_TAB_LINKS[key] ?? `/app/config/${key}`;

/** Itens da lista, um grupo depois do outro, sem os grupos vazios. */
export function adminTabGroups(items: AdminTabItem[]) {
  const groups: { label: string; items: AdminTabItem[] }[] = [];
  for (const item of items) {
    if (item.hidden) continue;
    const last = groups.at(-1);
    if (last?.label === item.groupLabel) last.items.push(item);
    else groups.push({ label: item.groupLabel, items: [item] });
  }
  return groups;
}
