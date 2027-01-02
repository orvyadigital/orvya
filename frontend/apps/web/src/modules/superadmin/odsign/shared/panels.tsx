import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Badge, Button, Card, Dropdown, Icon, Select, StatusDot, type MenuItem } from '@orvya/ui';
import { dateTime, relative } from '@/lib/format';
import { useOds } from '../client';
import { odsPath } from '../paths';
import { OdsLink, SaveBar, type OdsTone } from '../ui';
import { actionTone } from './actionTone';
import type { OdsActivity, OdsFeatureRow } from './types';

/** Botão "Ações" no topo da conta e da pessoa. Como o ⋮ das linhas, some quando não sobra nenhuma para quem está vendo. */
export function ActionsMenu({ items, loading }: { items: MenuItem[]; loading: boolean }) {
  if (!items.some((item) => !item.hidden && !item.separator)) return null;
  return (
    <Dropdown
      align="end"
      items={items}
      trigger={(props) => (
        <Button {...props} loading={loading}>
          Ações <Icon name="angle-down" aria-hidden />
        </Button>
      )}
    />
  );
}

/** A frase de um registro: "{quem} {ação} {alvo} {descrição}". */
export function ActivitySentence({
  item,
}: {
  item: Pick<OdsActivity, 'user' | 'action_label' | 'target_label' | 'description' | 'impersonated'>;
}) {
  return (
    <span className="text-sm [overflow-wrap:anywhere]">
      <span className="font-medium">{item.user}</span> {item.action_label}
      {item.target_label && ` ${item.target_label}`}
      {item.target_label !== null && item.description && (
        <span className="font-medium"> {item.description}</span>
      )}
      {item.impersonated && (
        <>
          {' '}
          <Badge tone="warning">acesso de atendimento</Badge>
        </>
      )}
    </span>
  );
}

export type OdsTimelineItem =
  | ({ kind: 'log'; id: string | number; at: string | null } & Omit<OdsActivity, 'id' | 'created_at'>)
  | {
      kind: 'payment';
      id: string | number;
      at: string | null;
      title: string;
      detail: string | null;
      tone: OdsTone;
      url?: string | null;
    };
const DOT = {
  success: 'success',
  danger: 'danger',
  warning: 'warning',
  info: 'info',
  neutral: 'neutral',
} as const;

/** Linha do tempo (log e cobranças), do mais novo para o mais antigo. */
export function OdsTimeline({ items, empty }: { items: OdsTimelineItem[]; empty?: string }) {
  if (!items.length)
    return <p className="m-0 text-sm text-muted-foreground">{empty ?? 'Nada registrado ainda.'}</p>;
  return (
    <ol className="m-0 flex list-none flex-col gap-4 p-0">
      {items.map((i) => {
        const tone = i.kind === 'log' ? actionTone(i.action) : i.tone;
        return (
          <li key={`${i.kind}:${i.id}`} className="flex items-start gap-3">
            {i.kind === 'log' ? (
              <Avatar name={i.user} src={i.avatar_url ?? undefined} decorative />
            ) : (
              <span className="mt-1.5">
                <StatusDot tone={DOT[tone as keyof typeof DOT] ?? 'neutral'} />
              </span>
            )}
            <div className="min-w-0 flex-1">
              {i.kind === 'log' ? (
                <ActivitySentence item={i} />
              ) : (
                <span className="text-sm font-medium">
                  <OdsLink href={i.url}>{i.title}</OdsLink>
                </span>
              )}
              <p className="m-0 text-xs text-muted-foreground" title={dateTime(i.at)}>
                {relative(i.at)}
                {i.kind === 'payment' && i.detail && ` · ${i.detail}`}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

type Choice = 'inherit' | 'on' | 'off';
const CHOICES = [
  { value: 'inherit', label: 'Herdar' },
  { value: 'on', label: 'Ligar' },
  { value: 'off', label: 'Desligar' },
];
/**
 * Herdar, Ligar ou Desligar cada funcionalidade para a conta ou a pessoa, com o valor em vigor e quem decidiu. Só o que
 * mudou aqui vai no pedido: o que outra pessoa ajustou enquanto a página estava aberta continua valendo.
 */
export function FeatureOverrides({
  title,
  hint,
  rows,
  scope,
  plan,
  accountId,
  loading,
  onSave,
}: {
  title: string;
  hint: string;
  rows: OdsFeatureRow[];
  scope: 'account' | 'user';
  plan: string | null;
  accountId?: number | null;
  loading?: boolean;
  onSave: (changed: Record<string, Choice>) => Promise<boolean>;
}) {
  const { has, canWrite } = useOds();
  const saved = useMemo<Record<string, Choice>>(
    () =>
      Object.fromEntries(
        rows.map((f) => [f.key, f.override === null ? 'inherit' : f.override ? 'on' : 'off']),
      ),
    [rows],
  );
  const [draft, setDraft] = useState<Record<string, Choice>>({});
  const changed = Object.fromEntries(Object.entries(draft).filter(([k, v]) => saved[k] !== v));
  const nameOf = (key: string | null) => rows.find((f) => f.key === key)?.name ?? key ?? '';
  const why = (f: OdsFeatureRow) => {
    if (f.level === 'user') return 'ajuste desta pessoa';
    if (f.level === 'account')
      return scope === 'account' ? (
        'ajuste desta conta'
      ) : accountId && has('accounts') ? (
        <Link to={odsPath.account(accountId, 'features')}>ajuste da conta</Link>
      ) : (
        'ajuste da conta'
      );
    if (f.level === 'plan') return `pelo plano ${plan ?? ''}`.trim();
    if (f.level === 'requires') return `depende de ${nameOf(f.requires)}, desligada`;
    return f.base ? 'padrão da plataforma, em todos os planos' : 'padrão da plataforma';
  };
  return (
    <Card
      title={title}
      footer={
        canWrite ? (
          <SaveBar
            dirty={!!Object.keys(changed).length}
            loading={loading}
            label="Salvar funções"
            onReset={() => setDraft({})}
            onSave={() => void onSave(changed).then((ok) => ok && setDraft({}))}
          />
        ) : undefined
      }
    >
      <p className="mt-0 text-sm text-muted-foreground">{hint}</p>
      <ul className="m-0 grid list-none gap-x-8 p-0 md:grid-cols-2">
        {rows.map((f) => (
          <li
            key={f.key}
            className="flex min-h-14 items-center justify-between gap-3 border-0 border-b border-solid border-border py-2.5"
          >
            <div className="min-w-0">
              <p className="m-0 text-sm font-medium">{f.name}</p>
              <p className="m-0 text-xs text-muted-foreground">
                <span className={f.effective ? 'text-success' : undefined}>
                  {f.effective ? 'Ligada' : 'Desligada'}
                </span>{' '}
                · {why(f)}
              </p>
            </div>
            <div className="w-32 shrink-0">
              <Select
                aria-label={f.name}
                disabled={!canWrite}
                value={draft[f.key] ?? saved[f.key]}
                options={CHOICES}
                onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value as Choice }))}
              />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Uso de um limite: "3 de 10", com a barra na cor do consumo; sem limite, só o número. */
export function UsageMeter({
  label,
  value,
  max,
  unit,
}: {
  label: string;
  value: number;
  max: number | null;
  unit?: string;
}) {
  const pct = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const color = pct >= 90 ? 'bg-destructive' : pct >= 70 ? 'bg-warning' : 'bg-primary';
  return (
    <div className="sa-block rounded-xl border border-solid border-border bg-card p-4">
      <p className="m-0 text-xs text-muted-foreground">{label}</p>
      <p className="m-0 mt-1 text-lg font-semibold tabular-nums">
        {value.toLocaleString('pt-BR')}
        {unit && ` ${unit}`}
        {max !== null && (
          <span className="text-sm font-normal text-muted-foreground"> de {max.toLocaleString('pt-BR')}</span>
        )}
      </p>
      {max !== null ? (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
        </div>
      ) : (
        <p className="m-0 mt-1 text-xs text-muted-foreground">sem limite</p>
      )}
    </div>
  );
}
