import type { ReactNode } from 'react';
import type { ActivityTitleType } from '@orvya/shared';
import { Icon, type IconName } from '@orvya/ui';
import { useMe, usePerms } from '@/lib/auth';
import { useCaptainStatus } from '@/modules/captain/api';
import { useIaName } from '@/modules/captain/brand';
import { KNOWLEDGE_SECTIONS, captainConfigHref } from '@/modules/captain/configLinks';
import {
  INTEGRATIONS_PATH,
  integrationHref,
  useIntegrations,
  type IntegrationKey,
} from '@/modules/integrations/catalog';
import { useWhatsAppEnabled } from '@/modules/whatsapp/api';

export const SETTINGS_HOME = '/app/config';

/** Tabelas de títulos das atividades: rótulo, ícone e endereço de cada uma. */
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

export interface SettingsItem {
  /** Também é a chave da fixação no menu principal (`config/<key>`): não muda depois de publicada. */
  key: string;
  label: string;
  /** Nome no menu principal, quando o daqui se confundiria com outro item dele. */
  navLabel?: string;
  /** Uma frase, no cartão do Início das configurações. */
  description: string;
  icon: ReactNode;
  to: string;
  /** Outro endereço que abre a mesma página. */
  also?: string;
  hidden?: boolean;
  /** Outros termos que levam a ela na pesquisa. */
  words?: string;
  /** O que há dentro dela, fora do menu mas achado pela pesquisa (`#id` do SettingsSection). */
  pages?: { key: string; label: string; to: string; words?: string }[];
}

export type SettingsTone = 'primary' | 'success' | 'warning' | 'neutral';

export interface SettingsGroup {
  key: string;
  label: string;
  /** No menu, ao lado do nome; os ícones dos itens ficam no Início e no menu principal. */
  icon: IconName;
  /** Cor do quadrado do ícone nos cartões do Início. */
  tone: SettingsTone;
  items: SettingsItem[];
}

/** Ícone de marca na medida dos ícones do menu. */
const Brand = ({ children }: { children: ReactNode }) => (
  <span aria-hidden className="grid size-4 shrink-0 place-items-center [&>*]:size-4!">
    {children}
  </span>
);

/**
 * As configurações que a pessoa acessa, em grupos (02/01/2027, pedido do dono, na organização da Intercom): uma lista só para
 * o menu, o Início, a pesquisa e as fixações do menu principal. Cada item tem a própria permissão; grupo vazio não aparece.
 */
export function useSettingsGroups(): SettingsGroup[] {
  const ia = useIaName();
  const me = useMe();
  const perms = usePerms();
  const admin = perms.can('admin.access');
  const captain = !!useCaptainStatus(admin).data?.available && admin;
  const whatsapp = useWhatsAppEnabled() && admin;
  const integrations = useIntegrations();
  const financial = perms.can('financial.access') && perms.feature('financial');

  /** Página de uma integração, no grupo do assunto dela ou no das integrações. */
  const integration = (key: IntegrationKey, patch: Partial<SettingsItem> = {}): SettingsItem[] =>
    integrations
      .filter((item) => item.key === key)
      .map(({ label, description, icon, words }) => ({
        key: `integrations/${key}`,
        label,
        description,
        words,
        icon: <Brand>{icon}</Brand>,
        to: integrationHref(key),
        ...patch,
      }));

  const groups: SettingsGroup[] = [
    {
      key: 'office',
      label: 'Escritório',
      icon: 'building',
      tone: 'primary',
      items: [
        {
          key: 'office',
          label: 'Geral',
          navLabel: 'Escritório',
          description: 'Nome, logotipo, endereço e prazos do escritório.',
          icon: <Icon name="building" />,
          to: '/app/config/office',
          hidden: !admin,
          words: 'dados',
          pages: [
            {
              key: 'dados',
              label: 'Logotipo e dados do escritório',
              to: '/app/config/office#dados',
              words: 'cnpj cpf telefone oab ccm site área de atuação',
            },
            {
              key: 'endereco',
              label: 'Endereço do escritório',
              to: '/app/config/office#endereco',
              words: 'cep',
            },
            {
              key: 'recesso',
              label: 'Prazos no fim do ano e retorno do cliente',
              to: '/app/config/office#prazos',
              words: 'recesso suspensão atendimento aguardando',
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
          key: 'access',
          label: 'Usuários',
          description: 'Quem entra no Orvya, com que perfil e o que cada um acessa.',
          icon: <Icon name="users" />,
          to: '/app/config/access',
          hidden: !admin,
          words: 'acesso membros permissões convite',
        },
        {
          key: 'access/clients',
          label: 'Portal do cliente',
          description: 'Clientes que acompanham os próprios processos.',
          icon: <Icon name="address-book" />,
          to: '/app/config/access?section=clients',
          hidden: !admin || me.features?.customerPortal === false,
          words: 'acesso clientes',
        },
        {
          key: 'teams',
          label: 'Equipes',
          description: 'Divida o trabalho e restrinja o acesso aos processos.',
          icon: <Icon name="users" />,
          to: '/app/config/teams',
          hidden: !admin,
        },
        {
          key: 'holidays',
          label: 'Feriados',
          description: 'Os dias que a sugestão de prazos e os workflows pulam.',
          icon: <Icon name="calendar-alt" />,
          to: '/app/config/holidays',
          hidden: !admin,
        },
      ],
    },
    {
      key: 'billing',
      label: 'Assinatura',
      icon: 'credit-card',
      tone: 'success',
      items: [
        {
          key: 'plan',
          label: 'Plano e faturas',
          description: 'O plano do escritório, as faturas e a forma de pagamento.',
          icon: <Icon name="credit-card" />,
          to: '/app/plan',
          hidden: !admin || !perms.can('plan.manage'),
          words: 'assinatura cartão boleto pix cobrança',
        },
        {
          key: 'captain/usage',
          label: `Créditos do ${ia}`,
          description: 'Quanto foi usado no mês, por função e por pessoa.',
          icon: <Icon name="chart-bar" />,
          to: captainConfigHref('usage'),
          hidden: !captain,
          words: 'uso consumo',
        },
      ],
    },
    {
      key: 'inbox',
      label: 'Caixa de entrada',
      icon: 'inbox',
      tone: 'warning',
      items: [
        ...integration('whatsapp'),
        {
          key: 'messages',
          label: 'Respostas rápidas',
          description: 'Textos prontos para as conversas, com os dados do cliente.',
          icon: <Icon name="comments" />,
          to: '/app/config/messages',
          hidden: !whatsapp,
          words: 'whatsapp mensagens variáveis',
        },
      ],
    },
    {
      key: 'work',
      label: 'Processos e agenda',
      icon: 'folder',
      tone: 'primary',
      items: [
        {
          key: 'publications',
          label: 'Publicações',
          navLabel: 'Nomes das publicações',
          description: 'Os nomes acompanhados nos diários oficiais e quem recebe.',
          icon: <Icon name="bullhorn" />,
          to: '/app/publications/settings',
          hidden: !perms.feature('publications') || !perms.can('publications.access'),
          words: 'oab nome captura intimações',
        },
        {
          key: 'stages',
          label: 'Status do Kanban',
          description: 'As colunas do quadro: nome, cor e ordem.',
          icon: <Icon name="kanban" />,
          to: '/app/config/stages',
          hidden: !admin,
          words: 'crm colunas fases quadro atividades',
        },
        ...TABLE_SECTIONS.map((item) => {
          const name = item.label.toLocaleLowerCase('pt-BR');
          return {
            key: `tables/${item.slug}`,
            label: `Títulos de ${name}`,
            description: `Os títulos prontos para escolher ao criar ${name}.`,
            icon: <Icon name={item.icon} />,
            to: `/app/config/tables/${item.slug}`,
            // Sem tabela no endereço, a página abre em Eventos.
            also: item.slug === 'events' ? '/app/config/tables' : undefined,
            hidden: !admin,
            words: 'tabelas observação padrão',
          };
        }),
      ],
    },
    {
      key: 'documents',
      label: 'Documentos',
      icon: 'file-alt',
      tone: 'success',
      items: [
        {
          key: 'templates',
          label: 'Modelos de documento',
          description: 'Documentos em Word preenchidos com os dados do cliente e do processo.',
          icon: <Icon name="file-alt" />,
          to: '/app/documents/templates',
          hidden: !admin,
        },
        {
          key: 'captain/pieces',
          label: 'Peças e assinaturas',
          description: `Signatários, cidade e conta que o ${ia} usa nas peças.`,
          icon: <Icon name="file-signature" />,
          to: captainConfigHref('pieces'),
          hidden: !captain,
          words: 'preposto alvará razão social',
        },
        ...integration('odsign', { label: 'Assinatura digital', words: 'odsign eletrônica envelope' }),
      ],
    },
    {
      key: 'finance',
      label: 'Financeiro',
      icon: 'dollar-sign',
      tone: 'warning',
      items: [
        {
          key: 'finance/accounts',
          label: 'Contas',
          navLabel: 'Contas financeiras',
          description: 'As contas do escritório e o saldo inicial de cada uma.',
          icon: <Icon name="money-bill" />,
          to: '/app/config/finance/accounts',
          also: '/app/config/finance',
          hidden: !financial,
          words: 'banco caixa credenciamento',
        },
        {
          key: 'finance/categories',
          label: 'Categorias',
          navLabel: 'Categorias financeiras',
          description: 'Como as entradas e as saídas são classificadas.',
          icon: <Icon name="tag" />,
          to: '/app/config/finance/categories',
          hidden: !financial,
        },
        {
          key: 'finance/cost-centers',
          label: 'Centros de custo',
          description: 'A quem ou a que cada lançamento pertence.',
          icon: <Icon name="sitemap" />,
          to: '/app/config/finance/cost-centers',
          hidden: !financial,
        },
        {
          key: 'finance/billing',
          label: 'Faturamento',
          description: 'O número da próxima fatura e os impostos retidos.',
          icon: <Icon name="receipt" />,
          to: '/app/config/finance/billing',
          hidden: !financial || !admin,
          words: 'fatura numeração impostos retenção simples nacional',
        },
      ],
    },
    {
      key: 'ai',
      label: `${ia} e automação`,
      icon: 'sparkles',
      tone: 'primary',
      items: [
        {
          key: 'captain/features',
          label: 'Funcionalidades',
          navLabel: ia,
          description: `O que o ${ia} faz no escritório.`,
          icon: <Icon name="sliders-h" />,
          to: captainConfigHref('features'),
          also: '/app/config/captain',
          hidden: !captain,
          words: 'inteligência artificial triagem base jurídica',
        },
        {
          key: 'captain/access',
          label: 'Quem pode usar',
          navLabel: `Quem usa o ${ia}`,
          description: 'As pessoas que usam e o teto de créditos por mês.',
          icon: <Icon name="lock" />,
          to: captainConfigHref('access'),
          hidden: !captain,
          words: 'utilização limite teto',
        },
        ...KNOWLEDGE_SECTIONS.map(({ key, label }) => ({
          key: `captain/assistant/${key}`,
          label,
          navLabel: `${ia}: ${label.toLocaleLowerCase('pt-BR')}`,
          ...KNOWLEDGE_CARDS[key],
          icon: <Icon name={KNOWLEDGE_CARDS[key].icon} />,
          to: captainConfigHref('assistant', key),
          also: key === 'assistants' ? '/app/config/captain/assistant' : undefined,
          hidden: !captain,
          words: 'base de conhecimento',
        })),
        {
          key: 'workflows',
          label: 'Workflows',
          description: 'Listas de atividades predefinidas, criadas de uma vez.',
          icon: <Icon name="sitemap" />,
          to: '/app/workflows',
          hidden: !admin || !perms.feature('workflows'),
          words: 'automação modelos de atividades',
        },
      ],
    },
    {
      key: 'integrations',
      label: 'Integrações',
      icon: 'plug',
      tone: 'success',
      items: [
        {
          key: 'integrations',
          label: 'Todas as integrações',
          navLabel: 'Integrações',
          description: 'Conecte o Orvya aos serviços que o escritório já usa.',
          icon: <Icon name="plugs" />,
          to: INTEGRATIONS_PATH,
        },
        // O WhatsApp e a assinatura digital ficam no grupo do assunto deles.
        ...integrations
          .filter(({ key }) => key !== 'whatsapp' && key !== 'odsign')
          .flatMap(({ key }) => integration(key)),
      ],
    },
    {
      key: 'data',
      label: 'Dados',
      icon: 'database',
      tone: 'neutral',
      items: [
        {
          key: 'tags',
          label: 'Etiquetas',
          description: 'Organize contatos, processos, atendimentos e conversas.',
          icon: <Icon name="tag" />,
          to: '/app/config/tags',
          hidden: !admin,
        },
        {
          key: 'data',
          label: 'Importações e exportações',
          description: 'Traga e baixe contatos, processos e atividades em planilha.',
          icon: <Icon name="database" />,
          to: '/app/config/data',
          words: 'excel csv xlsx migração backup baixar',
        },
      ],
    },
    {
      key: 'me',
      label: 'Pessoal',
      icon: 'user',
      tone: 'neutral',
      items: [
        {
          key: 'profile',
          label: 'Meu perfil',
          description: 'O seu nome e a sua foto.',
          icon: <Icon name="circle-user" />,
          to: '/app/profile/identification',
          words: 'avatar imagem',
          pages: [
            {
              key: 'anuncios',
              label: 'Medição de anúncios',
              to: '/app/profile/identification#anuncios',
              words: 'privacidade dados',
            },
          ],
        },
        {
          key: 'security',
          label: 'Segurança da conta',
          description: 'E-mail, celular, senha e as contas com que você entra.',
          icon: <Icon name="shield-check" />,
          to: '/app/profile/security',
          words: 'telefone acesso login google microsoft apple entrar conectar',
        },
        {
          key: 'notifications',
          label: 'Notificações',
          description: 'O que avisar e por onde.',
          icon: <Icon name="bell" />,
          to: '/app/profile/notifications',
          words: 'e-mail alertas andamentos publicações tarefas financeiro resumo diário frequência',
        },
        {
          key: 'calendar',
          label: 'Agenda e fuso horário',
          description: 'A hora da sua agenda e os calendários que a acompanham.',
          icon: <Icon name="clock" />,
          to: '/app/profile/calendar',
          words: 'região google agenda apple calendar outlook ical sincronizar',
          pages: [
            { key: 'fuso', label: 'Fuso horário', to: '/app/profile/calendar#fuso', words: 'hora região' },
          ],
        },
      ],
    },
  ];
  return groups
    .map((group) => ({ ...group, items: group.items.filter((item) => !item.hidden) }))
    .filter((group) => group.items.length > 0);
}

const KNOWLEDGE_CARDS: Record<
  (typeof KNOWLEDGE_SECTIONS)[number]['key'],
  { description: string; icon: IconName }
> = {
  assistants: { description: 'O jeito de responder e as instruções de cada assistente.', icon: 'robot' },
  documents: { description: 'Os arquivos que a IA consulta antes de responder.', icon: 'book-open' },
  responses: { description: 'Perguntas do escritório com a resposta pronta.', icon: 'question-circle' },
  scenarios: { description: 'O que fazer em cada situação.', icon: 'lightbulb' },
  tools: { description: 'O que a IA pode consultar e fazer no Orvya.', icon: 'wrench' },
};

interface Place {
  pathname: string;
  search: string;
}

/** Quanto do endereço aberto é deste (o mais longo vence); -1 quando ele é de outra página. */
function matched(to: string, { pathname, search }: Place) {
  const [path, query] = to.split('#')[0].split('?');
  if (pathname !== path && !pathname.startsWith(`${path}/`)) return -1;
  const params = new URLSearchParams(search);
  for (const [name, value] of new URLSearchParams(query)) if (params.get(name) !== value) return -1;
  return to.length;
}

/** A configuração do endereço aberto. */
export function findSetting(groups: SettingsGroup[], place: Place): SettingsItem | undefined {
  let best: { item: SettingsItem; length: number } | undefined;
  for (const item of groups.flatMap((group) => group.items)) {
    const length = Math.max(matched(item.to, place), item.also === place.pathname ? item.also.length : -1);
    if (length >= 0 && length > (best?.length ?? -1)) best = { item, length };
  }
  return best?.item;
}
