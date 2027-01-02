import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { findSetting, useSettingsGroups } from '@/modules/admin/adminTabs';
import { configKey, type NavConfigKey } from './navLayout';

/** As configurações que a pessoa acessa como itens do menu principal, para quem as fixou (01/01/2027, pedido do dono). */
export function useSettingsNav() {
  const groups = useSettingsGroups();
  const current = findSetting(groups, useLocation());
  const nav: Record<NavConfigKey, { to: string; label: string; icon: ReactNode; active: boolean }> = {};
  for (const item of groups.flatMap((group) => group.items))
    nav[configKey(item.key)] = {
      to: item.to,
      label: item.navLabel ?? item.label,
      icon: item.icon,
      active: item.key === current?.key,
    };
  return nav;
}
