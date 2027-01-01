import { EmptyState, PageHeader } from '@orvya/ui';
import { Navigate } from 'react-router-dom';
import { visibleNav } from '@/layouts/superAdminNav';
import { useMe } from '@/lib/auth';
import { AppHome, kpiItem } from '../../blocks/AppHome';
import { Load } from '../../blocks/Load';
import { useSaPerms } from '../../ui';
import { useOds } from '../client';
import { fromOdsign } from '../paths';
import { toOdsAttention, useOdsHome } from '../system/data';

/** Painel do ODSign. Ele junta as áreas: quem não cuida da Plataforma vai para a primeira página que pode abrir. */
export default function DashboardPage() {
  const me = useMe();
  const { connection } = useOds();
  const { canPlatform } = useSaPerms();
  const q = useOdsHome(canPlatform);
  if (canPlatform)
    return (
      <>
        <PageHeader title="Início" />
        <Load query={q}>
          {(d) => (
            <AppHome
              kpis={d.kpis.map((k) => kpiItem(k, fromOdsign(k.href)))}
              attention={toOdsAttention(d.attention)}
            />
          )}
        </Load>
      </>
    );
  const first = visibleNav(me.user, '', me.features, 'odsign', connection.modules)[0];
  return first ? (
    <Navigate to={first.to} replace />
  ) : (
    <EmptyState
      title="Nenhuma área do ODSign para você"
      description="Peça acesso a quem cuida da equipe do painel ou do ODSign."
    />
  );
}
