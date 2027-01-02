import type { ReactNode } from 'react';
import { Kpi, KpiRow, type KpiTone } from '@orvya/ui';
import { money } from '@/lib/format';
import { useSaPerms } from '../ui';
import { AttentionCard, type AttentionItem } from './Attention';

export interface KpiItem {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: KpiTone;
  to?: string | null;
}

/** Indicadores em linha, iguais em todas as páginas do console. */
export function Kpis({ items, label }: { items: KpiItem[]; label?: string }) {
  const { canOpen } = useSaPerms();
  return items.length ? (
    <KpiRow label={label} className="mb-5">
      {items.map(({ to, ...item }) => (
        <Kpi key={item.label} {...item} to={to && canOpen(to) ? to : undefined} />
      ))}
    </KpiRow>
  ) : null;
}

/** Um indicador como o servidor de cada app o entrega. */
export const kpiItem = (
  k: { label: string; value: number; detail: string | null; money?: boolean },
  to: string | null,
): KpiItem => ({
  label: k.label,
  value: k.money ? money(k.value) : k.value.toLocaleString('pt-BR'),
  hint: k.detail,
  to,
});

/** O Painel de um app: os indicadores dele e o que pede atenção. A mesma página nos dois. */
export const AppHome = ({ kpis, attention }: { kpis: KpiItem[]; attention: AttentionItem[] }) => (
  <>
    <Kpis items={kpis} label="Indicadores" />
    <AttentionCard items={attention} />
  </>
);
