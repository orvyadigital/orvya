import { Fragment, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ACTIVITY_TITLE_TYPES } from '@orvya/shared';
import { Icon, PageHeader, SectionsInMenu, Tabs, type IconName, type TabSection } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { DropdownMenuItem, DropdownMenuSeparator } from '@orvya/ui/shadcn/dropdown-menu';
import { sidebarNavigationItemClass } from '@orvya/ui/shadcn/sidebar';
import { HoverMenu } from '@/layouts/HoverMenu';
import { useMe, usePerms } from '@/lib/auth';
import { useCaptainStatus } from '@/modules/captain/api';
import { CAPTAIN_CONFIG_SECTIONS, KNOWLEDGE_SECTIONS } from '@/modules/captain/configLinks';
import { useMediaQuery } from '@/modules/matters/useMediaQuery';
import { useOdsignEnabled } from '@/modules/odsign/api';
import { useWhatsAppEnabled } from '@/modules/whatsapp/api';

/** Tabelas de títulos (Configurações › Tabelas): rótulo, ícone e endereço de cada uma. */
export const TABLE_SECTIONS: {
  type: (typeof ACTIVITY_TITLE_TYPES)[number];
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
 * Seções dentro de cada parte das configurações (Acesso, Integrações, Orvya IA, Tabelas): lista ao lado do item do menu ou,
 * em tela estreita, o menu da aba (TabSectionMenu). A seção aberta vem do endereço.
 */
function useAdminSections(): Partial<Record<AdminTabKey, TabSection[]>> {
  const { pathname, search } = useLocation();
  const me = useMe();
  const perms = usePerms();
  const odsign = useOdsignEnabled();
  const whatsapp = useWhatsAppEnabled();
  const portal = me.features?.customerPortal !== false;
  const clients = new URLSearchParams(search).get('section') === 'clients';
  const at = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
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
    integrations: [
      {
        key: 'whatsapp',
        label: 'WhatsApp',
        icon: <Icon name="whatsapp" />,
        to: '/app/integrations/whatsapp',
        hidden: !whatsapp || !perms.can('admin.access'),
        active: at('/app/integrations/whatsapp'),
      },
      {
        key: 'odsign',
        label: 'ODSign',
        icon: <Icon name="file-signature" />,
        to: '/app/integrations/odsign',
        hidden: !odsign,
        active: at('/app/integrations/odsign'),
      },
      {
        key: 'cobrancas',
        label: 'Cobranças',
        icon: <Icon name="hand-holding-usd" />,
        to: '/app/integrations/cobrancas',
        hidden: !perms.can('financial.access'),
        active: at('/app/integrations/cobrancas'),
      },
      {
        key: 'agenda',
        label: 'Agenda',
        icon: <Icon name="calendar-alt" />,
        to: '/app/integrations/agenda',
        active: at('/app/integrations/agenda'),
      },
    ],
    captain: [
      ...CAPTAIN_CONFIG_SECTIONS.filter((item) => item.key !== 'assistant').map((item) => ({
        key: item.key,
        label: item.label,
        icon: <Icon name={item.icon} />,
        to: `/app/config/captain/${item.key}`,
        active: at(`/app/config/captain/${item.key}`),
      })),
      ...KNOWLEDGE_SECTIONS.map((item, index) => ({
        key: `assistant/${item.key}`,
        label: item.label,
        to: `/app/config/captain/assistant/${item.key}`,
        divider: index === 0,
        active: at(`/app/config/captain/assistant/${item.key}`),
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
  publications: '/app/publications/settings',
  templates: '/app/documents/templates',
  integrations: '/app/integrations',
  workflows: '/app/workflows',
  plan: '/app/plan',
};

export function useAdminTabItems() {
  const perms = usePerms();
  const captain = useCaptainStatus(perms.can('admin.access'));
  const sections = useAdminSections();
  const items: {
    key: AdminTabKey;
    label: string;
    icon: ReactNode;
    hidden?: boolean;
    sectionMenu?: TabSection[];
  }[] = [
    { key: 'office', label: 'Escritório', icon: <Icon name="building" /> },
    { key: 'teams', label: 'Equipe', icon: <Icon name="users" /> },
    { key: 'access', label: 'Acesso', icon: <Icon name="lock" /> },
    {
      key: 'plan',
      label: 'Plano de uso',
      icon: <Icon name="credit-card" />,
      hidden: !perms.can('plan.manage'),
    },
    { key: 'templates', label: 'Modelos de documento', icon: <Icon name="file-alt" /> },
    { key: 'integrations', label: 'Integrações', icon: <Icon name="plugs" /> },
    { key: 'captain', label: 'Orvya IA', icon: <Icon name="captain" />, hidden: !captain.data?.available },
    {
      key: 'workflows',
      label: 'Workflows',
      icon: <Icon name="sitemap" />,
      hidden: !perms.feature('workflows'),
    },

    { key: 'tables', label: 'Tabelas', icon: <Icon name="table" /> },
    { key: 'tags', label: 'Etiquetas', icon: <Icon name="tag" /> },
    { key: 'messages', label: 'Modelos de mensagem', icon: <Icon name="comments" /> },
    { key: 'holidays', label: 'Feriados', icon: <Icon name="calendar-alt" /> },
  ];
  return items.map((item) => ({ ...item, sectionMenu: sections[item.key] }));
}

const tabHref = (key: AdminTabKey) => ADMIN_TAB_LINKS[key] ?? `/app/config/${key}`;

/** A partir daqui o menu lateral cabe ao lado do conteúdo; abaixo, as seções ficam em abas. */
const WIDE = '(min-width: 1024px)';

/**
 * Moldura das páginas de Configurações: o menu lateral secundário, à esquerda do conteúdo (28/12/2026, pedido do dono;
 * antes, abas no topo), e as mesmas seções em abas nas telas estreitas. Nas páginas de outros módulos, só aparece para
 * quem acessa as configurações; quem chega por outro caminho vê apenas a página do módulo.
 */
export function AdminLayout({ active, children }: { active: AdminTabKey; children: ReactNode }) {
  const perms = usePerms();
  const items = useAdminTabItems();
  const wide = useMediaQuery(WIDE);
  if (!perms.can('admin.access')) return <>{children}</>;
  // A trilha nomeia a página pelo h1 dela (ex.: "Novo workflow"), e não por este título comum.
  const title = (
    <div data-breadcrumb-skip className="contents">
      <PageHeader title="Configurações" className={wide ? 'mb-3 px-3' : undefined} />
    </div>
  );
  // O conteúdo fica no mesmo lugar da árvore nas duas larguras: girar o tablet não apaga o que a pessoa preenchia.
  return (
    <SectionsInMenu value={wide}>
      <div className={wide ? 'flex' : undefined}>
        {wide ? (
          <div
            key="menu"
            className="mr-6 -ml-3 min-h-[calc(100dvh-var(--shell-header-h)-var(--shell-top-offset)-6rem)] w-56 shrink-0 border-r border-border pr-3"
          >
            <div className="sticky top-[calc(var(--shell-header-h)+var(--shell-top-offset)+1.5rem)] max-h-[calc(100dvh-var(--shell-header-h)-var(--shell-top-offset)-3rem)] overflow-y-auto">
              {title}
              <AdminMenu active={active} items={items} />
            </div>
          </div>
        ) : (
          <div key="tabs">
            {title}
            <div className="mb-5 overflow-x-auto">
              <Tabs<AdminTabKey>
                value={active}
                renderLink={(item, props, content) => (
                  <Link {...props} to={tabHref(item.key)}>
                    {content}
                  </Link>
                )}
                items={items}
                ariaLabel={MENU_LABEL}
              />
            </div>
          </div>
        )}
        <div key="content" className="min-w-0 flex-1">
          {children}
        </div>
      </div>
    </SectionsInMenu>
  );
}

const MENU_LABEL = 'Seções das configurações';

/**
 * Itens com a altura, o fundo e o ícone dos do menu principal. O que tem seções as abre ao lado, com o mouse em cima e sem
 * ação no clique (30/12/2026, pedido do dono; antes, logo abaixo do item aberto).
 */
function AdminMenu({ active, items }: { active: AdminTabKey; items: ReturnType<typeof useAdminTabItems> }) {
  return (
    <nav aria-label={MENU_LABEL}>
      <ul className="m-0 flex list-none flex-col gap-px p-0.5">
        {items
          .filter((item) => !item.hidden)
          .map((item) => {
            const open = item.key === active;
            const sections = item.sectionMenu?.filter((section) => !section.hidden) ?? [];
            const label = (
              <>
                {item.icon}
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
              </>
            );
            if (sections.length < 2)
              return (
                <li key={item.key}>
                  <Link
                    to={tabHref(item.key)}
                    aria-current={open ? 'page' : undefined}
                    className={cn(sidebarNavigationItemClass, 'h-9 px-3 no-underline')}
                  >
                    {label}
                  </Link>
                </li>
              );
            // Sem a seção no endereço (/app/integrations), a página abre a primeira.
            const current = open && (sections.find((section) => section.active) ?? sections[0]);
            return (
              <li key={item.key}>
                <HoverMenu
                  trigger={
                    <button
                      type="button"
                      aria-current={open || undefined}
                      className={cn(
                        sidebarNavigationItemClass,
                        'h-9 cursor-default border-0 bg-transparent px-3 aria-expanded:bg-sidebar-accent',
                      )}
                    >
                      {label}
                      <Icon name="angle-right" className="size-3.5! shrink-0" aria-hidden />
                    </button>
                  }
                >
                  {sections.map((section, index) => (
                    <Fragment key={section.key}>
                      {section.divider && index > 0 && <DropdownMenuSeparator />}
                      <DropdownMenuItem
                        asChild
                        className="py-0 text-popover-foreground no-underline aria-[current=page]:bg-accent"
                      >
                        <Link to={section.to} aria-current={section === current ? 'page' : undefined}>
                          <span className="min-w-0 truncate">{section.label}</span>
                        </Link>
                      </DropdownMenuItem>
                    </Fragment>
                  ))}
                </HoverMenu>
              </li>
            );
          })}
      </ul>
    </nav>
  );
}
