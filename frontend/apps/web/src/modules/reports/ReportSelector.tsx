import type { ReactNode } from 'react';
import { Icon, type IconName } from '@orvya/ui';
import { SideNavGroup, SideNavLayout, SideNavLink, SideNavList } from '@/components/SideNav';
import { APP_NAV_ICONS } from '@/layouts/navIcons';
import { REPORT_GROUPS, REPORT_TABS, type ReportType } from './config';

const GROUP_ICONS: Record<(typeof REPORT_GROUPS)[number]['key'], IconName> = {
  office: 'building',
  matters: APP_NAV_ICONS.matters,
  financial: APP_NAV_ICONS.financial,
};

/** A Análise de atividades e o Business Intelligence abrem na mesma página dos relatórios (desde 05/12/2026). */
export type ReportsItem = ReportType | 'analysis' | 'bi';

const ANALYSES: { key: ReportsItem; label: string }[] = [
  { key: 'analysis', label: 'Análise de atividades' },
  { key: 'bi', label: 'Business Intelligence' },
];

/** Moldura dos Relatórios, com o menu secundário das Configurações: os grupos abrem os relatórios no próprio lugar. */
export function ReportSelector({
  type,
  reports,
  children,
}: {
  type: ReportsItem;
  reports: (typeof REPORT_TABS)[number][];
  children: ReactNode;
}) {
  const groups: { key: string; label: string; icon: IconName; items: typeof ANALYSES }[] = [
    ...REPORT_GROUPS.map(({ key, label }) => ({
      key,
      label,
      icon: GROUP_ICONS[key],
      items: reports
        .filter((report) => report.group === key)
        .map((report) => ({ key: report.key, label: report.label })),
    })).filter((group) => group.items.length > 0),
    { key: 'analyses', label: 'Análises', icon: 'chart-bar', items: ANALYSES },
  ];
  const current = groups.flatMap((group) => group.items).find((item) => item.key === type);
  return (
    <SideNavLayout
      id="reports"
      menuTitle="Relatórios"
      title={current?.label ?? 'Relatórios'}
      menu={
        <SideNavList id="reports" label="Tipos de relatório">
          {groups.map((group) => (
            <SideNavGroup
              key={group.key}
              id={`reports-${group.key}`}
              label={group.label}
              icon={<Icon name={group.icon} />}
              current={group.items.some((item) => item.key === type)}
            >
              {group.items.map((item) => (
                <li key={item.key}>
                  <SideNavLink
                    to={`?tab=${item.key}`}
                    label={item.label}
                    current={item.key === type}
                  />
                </li>
              ))}
            </SideNavGroup>
          ))}
        </SideNavList>
      }
    >
      {children}
    </SideNavLayout>
  );
}
