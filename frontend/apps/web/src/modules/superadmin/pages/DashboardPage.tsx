import { PageHeader } from '@orvya/ui';
import { AppHome, kpiItem } from '../blocks/AppHome';
import { Load } from '../blocks/Load';
import { toAttention, useDashboard } from './system/data';

/** Painel do Orvya: os indicadores e o que pede atenção, só das áreas da pessoa. O do servidor é o Painel geral. */
export default function DashboardPage() {
  const q = useDashboard();
  return (
    <>
      <PageHeader title="Início" />
      <Load query={q}>
        {(d) => (
          <AppHome
            kpis={d.cards.map((card) => kpiItem(card, card.link))}
            attention={toAttention(d.pending)}
          />
        )}
      </Load>
    </>
  );
}
