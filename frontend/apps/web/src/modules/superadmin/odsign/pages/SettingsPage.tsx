import { EmptyState, Icon, PageHeader, Tabs, type TabItem } from '@orvya/ui';
import { useUrlTab } from '../../kit';
import { useSaPerms } from '../../ui';
import { useOds } from '../client';
import type { OdsSettingsTab } from '../paths';
import { GENERAL_TABS, GeneralPanel } from '../settings/GeneralPanel';
import { MaintenancePanel } from '../settings/MaintenancePanel';
import { MobilePanel } from '../settings/MobilePanel';

/** As abas na ordem das Configurações do Orvya. */
const TABS = [
  { key: 'signup', label: 'Cadastro', icon: <Icon name="user-plus" /> },
  { key: 'communication', label: 'Comunicação', icon: <Icon name="bullhorn" /> },
  { key: 'app', label: 'Aplicativo', icon: <Icon name="palette" /> },
  { key: 'mobile', label: 'Apps do celular', icon: <Icon name="mobile" /> },
  { key: 'maintenance', label: 'Manutenção', icon: <Icon name="wrench" /> },
] as const satisfies readonly (TabItem & { key: OdsSettingsTab })[];

/** Configurações do ODSign. A manutenção é da Operação técnica; as outras abas, da Plataforma. */
export default function SettingsPage() {
  const { canPlatform, canOperations } = useSaPerms();
  const { has } = useOds();
  const tabs = has('system')
    ? TABS.filter((t) => (t.key === 'maintenance' ? canOperations : canPlatform))
    : [];
  const [tab, setTab] = useUrlTab<OdsSettingsTab>(tabs.map((t) => t.key));
  return (
    <>
      <PageHeader title="Configurações" />
      {tabs.length ? (
        <>
          <Tabs
            ariaLabel="Seções de configuração"
            className="mb-5"
            items={[...tabs]}
            value={tab}
            onChange={setTab}
          />
          {/* As três primeiras ficam montadas: o rascunho não se perde ao trocar de aba. */}
          {canPlatform && (
            <div hidden={!GENERAL_TABS.some((t) => t === tab)}>
              <GeneralPanel tab={tab} onTab={setTab} />
            </div>
          )}
          {tab === 'mobile' && <MobilePanel />}
          {tab === 'maintenance' && <MaintenancePanel />}
        </>
      ) : (
        <EmptyState
          illustration="lock"
          title="Seu acesso não inclui configurações"
          description="Peça o módulo Sistema do ODSign a quem cuida da equipe."
        />
      )}
    </>
  );
}
