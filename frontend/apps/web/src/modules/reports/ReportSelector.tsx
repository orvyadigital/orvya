import type { ReactNode } from 'react';
import { Icon, type IconName } from '@orvya/ui';
import { SideNavGroup, SideNavLayout, SideNavLink, SideNavList } from '@/components/SideNav';
import { APP_NAV_ICONS } from '@/layouts/navIcons';
import { REPORT_GROUPS, REPORT_TABS, type ReportType } from './config';

const reportIcons: Record<ReportType, IconName> = {
  activities: 'tasks',
  matters: APP_NAV_ICONS.matters,
  contacts: APP_NAV_ICONS.contacts,
  consultations: APP_NAV_ICONS.consultations,
  parties: 'users',
  values: 'dollar-sign',
  'cash-flow': 'chart-line',
  charges: APP_NAV_ICONS.charges,
  statement: 'receipt',
};

/** A Análise de atividades e o Business Intelligence abrem na mesma página dos relatórios (desde 05/12/2026). */
export type ReportsItem = ReportType | 'analysis' | 'bi';

const ANALYSES: { key: ReportsItem; label: string; icon: IconName }[] = [
  { key: 'analysis', label: 'Análise de atividades', icon: 'chart-area' },
  { key: 'bi', label: 'Business Intelligence', icon: 'chart-line' },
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
  const groups: { key: string; label: string; items: typeof ANALYSES }[] = [
    ...REPORT_GROUPS.map(({ key, label }) => ({
      key,
      label,
      items: reports
        .filter((report) => report.group === key)
        .map((report) => ({ key: report.key, label: report.label, icon: reportIcons[report.key] })),
    })).filter((group) => group.items.length > 0),
    { key: 'analyses', label: 'Análises', items: ANALYSES },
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
              current={group.items.some((item) => item.key === type)}
            >
              {group.items.map((item) => (
                <li key={item.key}>
                  <SideNavLink
                    to={`?tab=${item.key}`}
                    label={item.label}
                    icon={<Icon name={item.icon} aria-hidden />}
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
