import { useEffect, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Icon } from '@orvya/ui';
import { SideNavGroup, SideNavLayout, SideNavLink, SideNavList } from '@/components/SideNav';
import { configKey, pinItem, placeItem } from '@/layouts/navLayout';
import { useNavLayout } from '@/layouts/useNavLayout';
import { usePerms } from '@/lib/auth';
import { SettingsSearch } from './SettingsSearch';
import { SETTINGS_HOME, findSetting, useSettingsGroups, type SettingsGroup } from './adminTabs';

/**
 * Moldura das Configurações (02/01/2027, pedido do dono, no método da Intercom): à esquerda, a pesquisa, o Início e os grupos,
 * que abrem os itens no próprio lugar; à direita, a página, com o título e a ação principal no cabeçalho. O item aberto vem do
 * endereço. Vale também para as páginas de outros módulos; quem chega por eles e não acessa a configuração vê só a página.
 */
export function AdminLayout({
  title,
  children,
}: {
  /** No lugar do nome do item do menu (ex.: "Novo workflow"). */
  title?: ReactNode;
  children: ReactNode;
}) {
  const admin = usePerms().can('admin.access');
  const groups = useSettingsGroups();
  const location = useLocation();
  const { hash, key, pathname } = location;
  // Pesquisa que leva a outra seção da página já aberta.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.();
  }, [hash, key]);
  const current = findSetting(groups, location);
  const home = pathname === SETTINGS_HOME;
  if (!admin && !current && !home) return <>{children}</>;
  return (
    <SideNavLayout
      id="settings"
      menuTitle="Configurações"
      menu={
        <SettingsSearch groups={groups}>
          <SettingsNav groups={groups} current={current?.key} home={home} />
        </SettingsSearch>
      }
      title={title ?? current?.label ?? (home ? 'Início' : 'Configurações')}
    >
      {children}
    </SideNavLayout>
  );
}

/** O menu: o Início e os grupos. O alfinete de cada item o fixa no menu principal. */
function SettingsNav({
  groups,
  current,
  home,
}: {
  groups: SettingsGroup[];
  current?: string;
  home: boolean;
}) {
  const [nav, saveNav] = useNavLayout();
  return (
    <SideNavList id="settings" label="Seções das configurações">
      <SideNavLink to={SETTINGS_HOME} label="Início" icon={<Icon name="home" aria-hidden />} current={home} />
      {groups.map((group) => (
        <SideNavGroup
          key={group.key}
          id={`settings-${group.key}`}
          label={group.label}
          current={group.items.some((item) => item.key === current)}
        >
          {group.items.map((item) => {
            const pin = configKey(item.key);
            const pinned = nav.top.includes(pin);
            return (
              <li key={item.key}>
                <SideNavLink
                  to={item.to}
                  label={item.label}
                  icon={item.icon}
                  current={item.key === current}
                  pin={{
                    pinned,
                    toggle: () => void saveNav(pinned ? placeItem(nav, pin, 'hidden') : pinItem(nav, pin)),
                  }}
                />
              </li>
            );
          })}
        </SideNavGroup>
      ))}
    </SideNavList>
  );
}
