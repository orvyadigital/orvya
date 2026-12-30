import type { ReactNode } from 'react';
import { Icon } from '@orvya/ui';

export type SettingsSection = 'accounts' | 'categories' | 'cost-centers' | 'billing';

/** Seções de Financeiro › Configurações: as mesmas no menu da aba e na página. */
export const settingsSections = (
  admin: boolean,
): { key: SettingsSection; label: string; icon: ReactNode; hidden?: boolean }[] => [
  { key: 'accounts', label: 'Contas', icon: <Icon name="money-bill" /> },
  { key: 'categories', label: 'Categorias', icon: <Icon name="tag" /> },
  { key: 'cost-centers', label: 'Centros de custo', icon: <Icon name="sitemap" /> },
  { key: 'billing', label: 'Faturamento', icon: <Icon name="receipt" />, hidden: !admin },
];
