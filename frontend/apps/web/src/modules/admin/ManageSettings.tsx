import { useNavigate } from 'react-router-dom';
import { CircleIconButton, Dropdown, Icon, type IconName } from '@orvya/ui';
import { usePerms } from '@/lib/auth';

interface Setting {
  label: string;
  icon: IconName;
  to: string;
  /** Quem acessa; sem nada, só quem administra o escritório. */
  access?: 'financial.access';
  /** Função do plano que ela pede. */
  feature?: string;
}

const TAGS: Setting = { label: 'Etiquetas', icon: 'tag', to: '/app/config/tags' };
const DATA: Setting = { label: 'Importações e exportações', icon: 'database', to: '/app/config/data' };
const WORKFLOWS: Setting = {
  label: 'Workflows',
  icon: 'sitemap',
  to: '/app/workflows',
  feature: 'workflows',
};
const ACCOUNTS: Setting = {
  label: 'Contas financeiras',
  icon: 'money-bill',
  to: '/app/config/finance/accounts',
  access: 'financial.access',
  feature: 'financial',
};

/** As configurações que dizem respeito a cada módulo; os endereços são os do menu das Configurações (adminTabs.tsx). */
const MODULES = {
  matters: [TAGS, WORKFLOWS, DATA],
  contacts: [
    TAGS,
    { label: 'Portal do cliente', icon: 'address-book', to: '/app/config/access?section=clients' },
    DATA,
  ],
  consultations: [TAGS, { label: 'Retorno do cliente', icon: 'clock', to: '/app/config/office#prazos' }],
  calendar: [
    { label: 'Títulos das atividades', icon: 'table', to: '/app/config/tables/events' },
    { label: 'Feriados', icon: 'calendar-alt', to: '/app/config/holidays' },
    { label: 'Equipes', icon: 'users', to: '/app/config/teams' },
  ],
  crm: [
    { label: 'Status do Kanban', icon: 'kanban', to: '/app/config/stages' },
    { label: 'Títulos das atividades', icon: 'table', to: '/app/config/tables/events' },
    WORKFLOWS,
  ],
  financial: [
    ACCOUNTS,
    { ...ACCOUNTS, label: 'Categorias', icon: 'tag', to: '/app/config/finance/categories' },
    { ...ACCOUNTS, label: 'Centros de custo', icon: 'sitemap', to: '/app/config/finance/cost-centers' },
    { label: 'Faturamento', icon: 'receipt', to: '/app/config/finance/billing', feature: 'financial' },
  ],
  charges: [ACCOUNTS],
} satisfies Record<string, Setting[]>;

/**
 * "Gerenciar" no cabeçalho do módulo (02/01/2027, pedido do dono, como na Intercom): leva às configurações dele. Só aparece para
 * quem acessa alguma; com uma só, o botão já a abre.
 */
export function ManageSettings({ module }: { module: keyof typeof MODULES }) {
  const navigate = useNavigate();
  const perms = usePerms();
  const items = (MODULES[module] as Setting[]).filter(
    (item) => perms.can(item.access ?? 'admin.access') && (!item.feature || perms.feature(item.feature)),
  );
  if (!items.length) return null;
  if (items.length === 1)
    return (
      <CircleIconButton
        label={`Gerenciar ${items[0].label.toLowerCase()}`}
        onClick={() => navigate(items[0].to)}
      >
        <Icon name="cog" />
      </CircleIconButton>
    );
  return (
    <Dropdown
      align="end"
      trigger={(props) => (
        <CircleIconButton label="Gerenciar" {...props}>
          <Icon name="cog" />
        </CircleIconButton>
      )}
      items={items.map((item) => ({
        label: item.label,
        icon: <Icon name={item.icon} />,
        onClick: () => navigate(item.to),
      }))}
    />
  );
}
