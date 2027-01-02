import type { ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CircleIconButton, Icon } from '@orvya/ui';
import { SideNavGroup, SideNavLayout, SideNavLink, SideNavList } from '@/components/SideNav';
import {
  savedSegmentHref,
  segmentHref,
  useSavedSegments,
  useSegmentCounts,
  type GroupCounts,
} from './segments';

/**
 * Moldura do módulo Contatos (02/01/2027, pedido do dono, no método da Intercom): à esquerda, os segmentos, com a quantidade de
 * cada um; à direita, a lista, a ficha ou o cadastro. A lupa do menu abre a pesquisa da lista.
 */
export function ContactsLayout({
  title,
  header,
  hero,
  onSearch,
  children,
}: {
  title: ReactNode;
  /** No lugar do título (ex.: o campo de pesquisa). */
  header?: ReactNode;
  /** Cabeçalho da ficha, no lugar da barra do título. */
  hero?: ReactNode;
  /** Abre a pesquisa na própria lista; sem ele, a lupa leva à lista. */
  onSearch?: () => void;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  return (
    <SideNavLayout
      id="contacts"
      menuTitle="Contatos"
      menu={<ContactsMenu />}
      menuAction={
        <CircleIconButton
          size="icon-sm"
          label="Buscar contatos"
          onClick={onSearch ?? (() => navigate('/app/contacts', { state: { search: true } }))}
        >
          <Icon name="search" />
        </CircleIconButton>
      }
      title={title}
      header={header}
      hero={hero}
    >
      {children}
    </SideNavLayout>
  );
}

const GROUPS = [
  { kind: 'PERSON', counts: 'people', label: 'Pessoas', icon: 'users', add: 'Adicionar pessoa' },
  { kind: 'COMPANY', counts: 'companies', label: 'Empresas', icon: 'building', add: 'Adicionar empresa' },
] as const;
const ROLES: { label: string; isClient: string; count: keyof GroupCounts }[] = [
  { label: 'Todas', isClient: '', count: 'total' },
  { label: 'Clientes', isClient: 'true', count: 'clients' },
  { label: 'Contatos', isClient: 'false', count: 'contacts' },
];

function ContactsMenu() {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const counts = useSegmentCounts().data;
  const saved = useSavedSegments().data ?? [];
  const params = new URLSearchParams(search);
  const list = pathname === '/app/contacts';
  const view = (list && params.get('view')) || '';
  const openSaved = saved.some((segment) => segment.id === view);
  // Os filtros somados a um segmento não tiram a pessoa dele.
  const inMenu = list && !openSaved;
  const kind = params.get('kind') ?? '';
  const isClient = params.get('isClient') ?? '';
  return (
    <SideNavList id="contacts" label="Segmentos dos contatos">
      <SideNavLink
        to={segmentHref()}
        label="Todos os contatos"
        count={counts?.total}
        current={inMenu && !kind}
      />
      {GROUPS.map((group) => (
        <SideNavGroup
          key={group.kind}
          id={`contacts-${group.counts}`}
          label={group.label}
          icon={<Icon name={group.icon} />}
          current={inMenu && kind === group.kind}
          defaultOpen
          action={
            <CircleIconButton
              size="icon-xs"
              label={group.add}
              onClick={() => navigate(`/app/contacts/new?kind=${group.kind}`)}
            >
              <Icon name="plus" />
            </CircleIconButton>
          }
        >
          {ROLES.map((role) => (
            <li key={role.label}>
              <SideNavLink
                nested
                to={segmentHref({
                  kind: group.kind,
                  ...(role.isClient ? { isClient: role.isClient } : {}),
                })}
                label={role.label}
                count={counts?.[group.counts][role.count]}
                current={inMenu && kind === group.kind && isClient === role.isClient}
              />
            </li>
          ))}
        </SideNavGroup>
      ))}
      {saved.length > 0 && (
        <SideNavGroup
          id="contacts-saved"
          label="Segmentos salvos"
          icon={<Icon name="star" />}
          current={openSaved}
          defaultOpen
        >
          {saved.map((segment) => (
            <li key={segment.id}>
              <SideNavLink
                nested
                to={savedSegmentHref(segment)}
                label={segment.name}
                current={segment.id === view}
              />
            </li>
          ))}
        </SideNavGroup>
      )}
      <div className="side-nav-end">
        <SideNavLink
          to="/app/contacts/duplicates"
          label="Possíveis duplicados"
          icon={<Icon name="clone" />}
          current={pathname === '/app/contacts/duplicates'}
        />
        <SideNavLink
          to="/app/trash?type=CONTACT"
          label="Lixeira"
          icon={<Icon name="trash-alt" />}
          current={false}
        />
      </div>
    </SideNavList>
  );
}
