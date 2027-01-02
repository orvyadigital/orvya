import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, EmptyState, Icon, SearchBox, Switch, Tabs, Toolbar, Tooltip } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import { EntityCard, ENTITY_CARD_GRID, FilterSectionLayout } from '../../kit';
import { useOds, useOdsPage } from '../client';
import { odsPath } from '../paths';
import { matches } from '../plans/common';
import { PlansHeader } from '../plans/PlansHeader';
import { OdsLoad, useOdsFilters } from '../ui';
import { useOdsAsk } from '../shared/actions';
import { FeatureOverridesDrawer } from '../integrations/FeatureOverridesDrawer';

interface Feature {
  key: string;
  name: string;
  area: string;
  enabled: boolean;
  /** Quantos ajustes por plano, conta e pessoa; sem nenhum, vem como lista vazia. */
  overrides: Record<string, number> | [];
}
interface Props {
  featureRows: Feature[];
  can: { app: boolean; superadmin: boolean };
}
type Area = 'app' | 'superadmin';
type Scope = 'plan' | 'account' | 'user';

const SCOPE: Record<Scope, [string, string]> = {
  plan: ['plano', 'planos'],
  account: ['conta', 'contas'],
  user: ['pessoa', 'pessoas'],
};
const countOf = (f: Feature, scope: Scope) =>
  Array.isArray(f.overrides) ? 0 : Number(f.overrides[scope] ?? 0);
const overridesOf = (f: Feature) =>
  (Object.keys(SCOPE) as Scope[])
    .map((scope) => ({ scope, count: countOf(f, scope) }))
    .filter((o) => o.count > 0);
const label = (f: Feature) => f.name.replace('Superadmin: ', '');
const overrideText = ({ scope, count }: { scope: Scope; count: number }) =>
  `${count.toLocaleString('pt-BR')} ${SCOPE[scope][count === 1 ? 0 : 1]}`;
const ICON: Record<string, IconName> = {
  bulk_actions: 'tasks',
  whatsapp_signing: 'whatsapp',
  atende: 'user-headset',
  auth_document: 'id-card',
  auth_selfie: 'camera',
  access_code: 'key',
  contacts: 'address-book',
  docx_conversion: 'file-word',
  signer_attachments: 'paperclip',
  dropbox: 'cloud',
  google_drive: 'cloud',
  onedrive: 'cloud',
  'login.microsoft': 'sign-in',
  'login.google': 'sign-in',
  'login.apple': 'sign-in',
  'login.sms': 'sms',
  'login.phone': 'mobile',
  'envelopes.send': 'paper-plane',
  'envelopes.ai_recipients': 'sparkles',
  bulk_send: 'table',
  'billing.overage': 'receipt',
  'billing.usage': 'wallet',
  'billing.pix_automatic': 'repeat',
  referral: 'user-plus',
  reminders: 'bell',
  short_links: 'link',
  templates: 'copy',
  folders: 'folder',
  first_steps: 'flag',
  reports: 'chart-column',
  envelope_sets: 'file-signature',
  'two_factor.whatsapp': 'shield-check',
  webhooks: 'webhooks-logo',
  'superadmin.accounts': 'building',
  'superadmin.users': 'users',
  'superadmin.billing': 'receipt',
  'superadmin.plans': 'layer-group',
  'superadmin.integrations': 'plug',
  'superadmin.system': 'cog',
  'superadmin.team': 'user-tag',
};
const areaOf = (f: Feature): Area => (f.area === 'superadmin' ? 'superadmin' : 'app');

/** O que vale para todos os clientes (e para a equipe), e quem tem ajuste próprio. */
export default function FeaturesPage() {
  const q = useOdsPage<Props>('/funcionalidades');
  return (
    <>
      <PlansHeader page="functions" />
      <OdsLoad query={q}>{(p) => <Features {...p} />}</OdsLoad>
    </>
  );
}

function Features({ featureRows, can }: Props) {
  const { canWrite, has } = useOds();
  const f = useOdsFilters(['tab', 'state', 'q'] as const);
  const { askRun, pending } = useOdsAsk();
  const [viewing, setViewing] = useState<Feature | null>(null);
  const area: Area = f.values.tab === 'superadmin' ? 'superadmin' : 'app';
  const ofArea = (a: Area) => featureRows.filter((x) => areaOf(x) === a);
  const list = ofArea(area);
  const rows = list
    .filter((x) => !f.values.state || (f.values.state === 'on') === x.enabled)
    .filter((x) => matches(f.values.q, label(x)));
  const locked = !canWrite
    ? 'Seu acesso é só para consulta.'
    : can[area]
      ? null
      : area === 'superadmin'
        ? 'Só quem tem o módulo Equipe muda os módulos da equipe.'
        : 'Só quem tem o módulo Planos muda as funções do app.';
  const toggle = (x: Feature, enabled: boolean) => {
    const who =
      area === 'superadmin'
        ? 'todos os membros da equipe sem ajuste próprio'
        : 'todas as contas e pessoas sem ajuste próprio';
    const own = overridesOf(x);
    const count = own.reduce((n, o) => n + o.count, 0);
    void askRun(
      {
        title: `${enabled ? 'Ligar' : 'Desligar'} ${label(x)}?`,
        details: [
          {
            label: 'Padrão global',
            value: `${x.enabled ? 'ligada' : 'desligada'} → ${enabled ? 'ligada' : 'desligada'}`,
          },
        ],
        body: [
          `${enabled ? 'Passa a valer' : 'Deixa de valer'} na hora para ${who}.`,
          count === 0
            ? 'Ninguém tem ajuste próprio: a mudança vale para todos.'
            : count === 1
              ? `O ajuste próprio (${own.map(overrideText).join(', ')}) continua como está.`
              : `Os ${count.toLocaleString('pt-BR')} ajustes próprios (${own.map(overrideText).join(', ')}) continuam como estão.`,
          `Para desfazer, ${enabled ? 'desligue' : 'ligue'} de novo.`,
        ],
        confirm: enabled ? 'Ligar' : 'Desligar',
        danger: !enabled,
      },
      'PUT',
      '/funcionalidades',
      { key: x.key, enabled, scope: 'global' },
    );
  };
  const rowClass = 'flex min-h-11 items-center justify-between gap-3 px-3 py-2';
  return (
    <>
      <Tabs
        ariaLabel="Área"
        className="mb-5"
        value={area}
        onChange={(tab) => f.set({ tab: tab === 'app' ? null : tab, state: null, q: null })}
        items={[
          { key: 'app', label: 'App', count: ofArea('app').length },
          { key: 'superadmin', label: 'Módulos da equipe', count: ofArea('superadmin').length },
        ]}
      />
      <FilterSectionLayout
        group={{
          key: 'state',
          title: 'Situação',
          allLabel: 'Todas as situações',
          options: [
            { value: 'on', label: 'Ligadas', count: list.filter((x) => x.enabled).length },
            { value: 'off', label: 'Desligadas', count: list.filter((x) => !x.enabled).length },
          ],
        }}
        value={f.values.state}
        onChange={(state) => f.set({ state })}
      >
        <Toolbar>
          <SearchBox
            inputLabel="Buscar função"
            value={f.values.q}
            onCommit={(value) => f.set({ q: value })}
          />
          {f.values.q && (
            <Button variant="link" size="sm" onClick={() => f.set({ q: null })}>
              Limpar filtros
            </Button>
          )}
        </Toolbar>
        {locked && <p className="mt-0 mb-3 text-sm text-muted-foreground">{locked}</p>}
        {rows.length ? (
          <ul aria-label="Funções" className={cn(ENTITY_CARD_GRID, 'm-0 list-none p-0')}>
            {rows.map((x) => {
              const own = overridesOf(x);
              return (
                <li key={x.key} className="min-w-0">
                  <EntityCard
                    title={label(x)}
                    icon={<Icon name={ICON[x.key] ?? 'layer-group'} />}
                    iconActive={x.enabled}
                    status={
                      <span className="text-xs text-muted-foreground">
                        {own.length
                          ? `Ajuste próprio em ${own.map(overrideText).join(', ')}`
                          : 'Sem ajustes próprios'}
                      </span>
                    }
                  >
                    <ul className="m-0 list-none divide-y divide-border rounded-md border border-border p-0">
                      <li className={rowClass}>
                        <span className="min-w-0 truncate text-sm">
                          {area === 'superadmin' ? 'Toda a equipe' : 'Todas as contas'}
                        </span>
                        <Tooltip content={locked}>
                          <span>
                            <Switch
                              checked={x.enabled}
                              disabled={!!locked || pending}
                              onChange={(value) => toggle(x, value)}
                              label={<span className="sr-only">{label(x)}</span>}
                            />
                          </span>
                        </Tooltip>
                      </li>
                      {own.length > 0 && (
                        <li className={rowClass}>
                          <span className="min-w-0 truncate text-sm">Ajustes próprios</span>
                          <Button
                            size="sm"
                            variant="link"
                            aria-label={`Ver os ajustes próprios de ${label(x)}`}
                            onClick={() => setViewing(x)}
                          >
                            Ver
                          </Button>
                        </li>
                      )}
                    </ul>
                  </EntityCard>
                </li>
              );
            })}
          </ul>
        ) : f.values.q ? (
          <EmptyState compact filtered title="Nenhuma função encontrada" />
        ) : (
          <EmptyState compact illustration="empty" title="Nenhuma função nesta situação" />
        )}
        {area === 'superadmin' && (
          <p className="mt-3 mb-0 text-xs text-muted-foreground">
            Para dar ou tirar módulos de um membro específico, use{' '}
            {has('team') ? <Link to={odsPath.team()}>Equipe</Link> : 'Equipe'}.
          </p>
        )}
      </FilterSectionLayout>
      {viewing && (
        <FeatureOverridesDrawer
          key={viewing.key}
          feature={{ key: viewing.key, name: label(viewing) }}
          onClose={() => setViewing(null)}
        />
      )}
    </>
  );
}
