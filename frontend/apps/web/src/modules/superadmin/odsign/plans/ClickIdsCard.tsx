import { Link } from 'react-router-dom';
import { Card, Switch } from '@orvya/ui';
import { todayIso } from '@/lib/format';
import { useOds, useOdsAction } from '../client';
import { odsPath } from '../paths';
import { DownloadButton, SwitchText } from './common';

export interface AdConversions {
  click_ids: boolean;
  destinations: { key: string; enabled: boolean; counts: Record<string, number> }[];
}

const DESTINATION: Record<string, string> = { google: 'Google Ads' };
const COUNTS = [
  ['pending', 'na fila'],
  ['exported', 'exportadas'],
  ['skipped', 'sem envio (oposição)'],
] as const;
const countsLabel = (counts: Record<string, number>) =>
  COUNTS.filter(([key]) => counts[key])
    .map(([key, label]) => `${counts[key].toLocaleString('pt-BR')} ${label}`)
    .join(' · ') || 'nenhuma conversão ainda';

/** Identificadores de clique, que ligam o cadastro ao anúncio, e o arquivo de conversões para conferir. */
export function ClickIdsCard({ conversions }: { conversions: AdConversions }) {
  const { canWrite, has } = useOds();
  const { run, pending } = useOdsAction();
  const where = 'Integrações › Anúncios e conversões';
  return (
    <Card
      title="Identificadores de clique e Google Ads"
      meta="Ligam o cadastro ao anúncio de onde ele veio. Quem se opõe em Meu perfil não vai ao Google Ads."
    >
      <div className="flex flex-col gap-5">
        <Switch
          checked={conversions.click_ids}
          disabled={!canWrite || pending}
          onChange={(enabled) => void run('PUT', '/origem/identificadores', { enabled })}
          label={
            <SwitchText
              label="Guardar os identificadores de clique"
              hint="O gclid do Google Ads e, nos outros anúncios, só o nome da plataforma. Desligado, nada do clique é guardado."
            />
          }
        />
        <ul className="m-0 flex list-none flex-col gap-3 p-0 text-sm">
          {conversions.destinations.map((d) => (
            <li key={d.key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <span className="min-w-48 flex-1">
                <span className="font-medium">{DESTINATION[d.key] ?? d.key}</span> ·{' '}
                {d.enabled ? 'ligado' : 'desligado'}
                <span className="block text-xs text-muted-foreground">{countsLabel(d.counts)}</span>
              </span>
              <DownloadButton
                size="sm"
                path={`/origem/conversoes/${d.key}.csv`}
                name={`conversoes-${d.key}-${todayIso()}.csv`}
                label="Baixar arquivo"
              />
            </li>
          ))}
        </ul>
        <p className="m-0 text-xs text-muted-foreground">
          Baixar por aqui é só para conferir: nada passa a contar como enviado. Os nomes das conversões e a
          senha do arquivo ficam em{' '}
          {has('integrations') ? <Link to={odsPath.integrations()}>{where}</Link> : where}.
        </p>
      </div>
    </Card>
  );
}
