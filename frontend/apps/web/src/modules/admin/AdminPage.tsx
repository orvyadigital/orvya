import { lazy, Suspense, type ComponentType } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { EmptyState, PageHeader, PageLoading } from '@orvya/ui';
import { usePerms } from '@/lib/auth';
import { AdminLayout } from './AdminLayout';
import { SETTINGS_HOME } from './adminTabs';

const OfficeTab = lazy(() => import('./OfficeTab'));
const TeamsTab = lazy(() => import('./TeamsTab'));
const AccessTab = lazy(() => import('./AccessTab'));
const TablesTab = lazy(() => import('./TablesTab'));
const TagsTab = lazy(() => import('./TagsTab'));
const QuickRepliesTab = lazy(() => import('../messages/QuickRepliesTab'));
const HolidaysTab = lazy(() => import('./HolidaysTab'));
const CaptainTab = lazy(() => import('./CaptainTab'));
const DataTab = lazy(() => import('./DataTab'));
const FinanceSettings = lazy(() => import('../financial/SettingsTab'));
const SettingsHome = lazy(() => import('./SettingsHome'));
const StagesSettings = lazy(() => import('../crm/StagesSettings'));

/** Páginas daqui; `open`, as que a pessoa abre sem administrar o escritório (a própria página confere a permissão). */
const PAGES: Record<string, { page: ComponentType; open?: boolean }> = {
  office: { page: OfficeTab },
  teams: { page: TeamsTab },
  access: { page: AccessTab },
  stages: { page: StagesSettings },
  tables: { page: TablesTab },
  tags: { page: TagsTab },
  messages: { page: QuickRepliesTab },
  holidays: { page: HolidaysTab },
  captain: { page: CaptainTab },
  finance: { page: FinanceSettings, open: true },
  data: { page: DataTab, open: true },
};
/** Endereços antigos das partes que moram em outros módulos. */
const MOVED: Record<string, string> = {
  profile: '/app/profile/identification',
  notifications: '/app/profile/notifications',
  publications: '/app/publications/settings',
  templates: '/app/documents/templates',
  integrations: '/app/integrations',
  workflows: '/app/workflows',
  plan: '/app/plan',
};

/** Configurações (doc 01 §3.19): o Início, com todas elas, e as páginas do escritório. */
export default function AdminPage() {
  const { tab } = useParams();
  const perms = usePerms();
  if (tab && MOVED[tab]) return <Navigate to={MOVED[tab]} replace />;
  const entry = tab ? PAGES[tab] : { page: SettingsHome, open: true };
  if (!entry) return <Navigate to={SETTINGS_HOME} replace />;
  if (!entry.open && !perms.can('admin.access'))
    return (
      <>
        <PageHeader title="Configurações" />
        <EmptyState
          illustration="lock"
          title="Acesso restrito"
          description="Somente administradores do escritório acessam esta área."
        />
      </>
    );
  const Page = entry.page;
  return (
    <AdminLayout>
      <div className="flex flex-col gap-5">
        <Suspense fallback={<PageLoading />}>
          <Page />
        </Suspense>
      </div>
    </AdminLayout>
  );
}
