import { Icon, Tooltip, type IconSize, type TabItem } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { namePillClass } from '@/components/RecordPreview';
import type { MatterType } from './types';

/** O botão de copiar o número, na lista: a mesma pílula, com o ícone de 12 px. */
export const copyPillClass = cn(namePillClass, 'text-foreground [&_:is(svg,[data-symbol])]:size-3!');

/** A caixa do ícone de monitoramento, na lista: a pílula da prévia, mais larga que alta, com o ícone de 18 px. */
export const monitorPillClass = cn(
  namePillClass,
  'items-center justify-center rounded-full border border-border bg-background [&_:is(svg,[data-symbol])]:size-4.5!',
);

/**
 * Na ficha, o que fica ao lado do número (tribunal e monitoramento): a caixa redonda e o ícone dos botões do cabeçalho
 * (`CircleIconButton`), sem aumentar a linha do texto.
 */
export const headerCircleClass =
  '-my-1.5 inline-flex size-(--control-h-md) shrink-0 items-center justify-center rounded-full text-foreground hover:bg-secondary [&_:is(svg,[data-symbol])]:size-5!';

/**
 * Ícone do monitoramento automático do processo (vínculo com o tribunal), com um desenho por situação: ativo em verde
 * (Wi-Fi), com problema em amarelo (Wi-Fi com menos sinal: falha na última consulta ou suspenso pela cota do plano) e
 * desativado em cinza claro (Wi-Fi desligado). A situação também vai no nome acessível e na dica. Na lista e na ficha
 * do processo, com 16 px (`xs`), o menor degrau da escala de ícones.
 */
/** Ícone do vínculo com o tribunal. `className` dá a ele a caixa em volta (a pílula, na lista de processos). */
export function MonitorIcon({
  monitored,
  status,
  size = 'sm',
  className,
}: {
  monitored: boolean;
  status?: string | null;
  size?: IconSize;
  className?: string;
}) {
  const label =
    status === 'SUSPENDED'
      ? 'Monitoramento suspenso pela cota do plano'
      : status === 'PENDING'
        ? 'Monitoramento aguardando a primeira coleta'
        : !monitored
          ? 'Não vinculado ao tribunal'
          : status === 'FAILED'
            ? 'A última consulta ao tribunal falhou; nova tentativa automática'
            : 'Vinculado ao tribunal (busca automática)';
  const problem = status === 'SUSPENDED' || (monitored && status === 'FAILED');
  const active = monitored && !problem;
  return (
    <Tooltip content={label}>
      <span
        aria-label={label}
        role="img"
        data-state={active ? 'active' : problem ? 'problem' : 'off'}
        className={cn(
          active ? 'text-success' : problem ? 'text-warning' : 'text-muted-foreground/70',
          className,
        )}
        style={{ display: 'inline-flex' }}
      >
        <Icon name={active ? 'wifi' : problem ? 'wifi-2' : 'wifi-slash'} size={size} />
      </span>
    </Tooltip>
  );
}

/** Partes abaixo do número do processo, no formato "Autor x Réu", numa linha só: o que não cabe vira "…" (inteiro na dica). */
export function MatterSides({ title }: { title: string }) {
  return (
    <span className="block min-w-0 truncate [contain:inline-size]" title={title}>
      {title}
    </span>
  );
}

export type FinancialSection = 'registered' | 'values' | 'records';
/** Seções do Financeiro, no menu da aba e dentro dela; `section` é a aberta (a pedida na URL ou a primeira à vista). */
export function financialSections(type: MatterType, canSeeRecords: boolean, requested: string | null) {
  const items: TabItem<FinancialSection>[] = [
    {
      key: 'registered',
      label: 'Valores cadastrais',
      icon: <Icon name="file-alt" />,
      hidden: type !== 'LAWSUIT',
    },
    { key: 'values', label: 'Valores do processo', icon: <Icon name="chart-line" /> },
    {
      key: 'records',
      label: 'Lançamentos do escritório',
      icon: <Icon name="receipt" />,
      hidden: !canSeeRecords,
    },
  ];
  const visible = items.filter((item) => !item.hidden);
  const section = (visible.find((item) => item.key === requested) ?? visible[0]).key;
  return { items, section };
}

// O acompanhamento das ações em segundo plano fica no registro global do app (continua fora da página).
export { useJobPolling, type JobStatus } from '@/lib/backgroundJobs';
