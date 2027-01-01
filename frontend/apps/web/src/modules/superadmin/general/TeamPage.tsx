import { PageHeader, Tabs } from '@orvya/ui';
import { useUrlTab } from '../kit';
import { OdsGate } from '../odsign/OdsignArea';
import OdsTeamPanel from '../odsign/pages/TeamPanel';
import TeamPanel from '../pages/team/TeamPage';

const TABS = ['orvya', 'odsign'] as const;

/** Equipe do console: quem entra nele e o que faz no Orvya e, na outra aba, quem é da equipe do ODSign. */
export default function TeamPage() {
  const [tab, setTab] = useUrlTab(TABS, 'orvya', ['user', 'add']);
  return (
    <>
      <PageHeader title="Equipe" />
      <Tabs
        ariaLabel="Equipes"
        className="mb-5"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'orvya', label: 'Console e Orvya' },
          { key: 'odsign', label: 'ODSign' },
        ]}
      />
      {tab === 'odsign' ? (
        <OdsGate>
          <OdsTeamPanel />
        </OdsGate>
      ) : (
        <TeamPanel />
      )}
    </>
  );
}
