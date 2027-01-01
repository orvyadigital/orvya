import { useState } from 'react';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  Modal,
  Section,
  Segmented,
  Switch,
  Table,
  TextInput,
  Toolbar,
  type Column,
} from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { dateTime, plural, relative } from '@/lib/format';
import { useOds } from '../client';
import { OdsBadge, OdsKpis, OdsPagination, SaveBar, useOdsConfirm } from '../ui';
import { Fields, Note, useMessageAction } from './shared';
import {
  TEMPLATE_TONE,
  type WaCampaign,
  type WaMarketingData,
  type WaMarketingPerson,
  type WaMarketingTemplate,
} from './types';
import { WaCampaignDrawer, WaSingleSend, type CampaignEditing } from './WaCampaign';
import { WaPreview } from './WaPreview';

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '0%');
const TONE: Record<WaCampaign['status'], string> = {
  draft: 'neutral',
  scheduled: 'info',
  sending: 'info',
  active: 'success',
  paused: 'warning',
  sent: 'success',
  canceled: 'neutral',
};
const running = (c: WaCampaign) => ['scheduled', 'sending', 'active'].includes(c.status);
/** O que ainda existe na Meta ganha uma versão; o que saiu dela se cria de novo. */
const recreateLabel = (t: WaMarketingTemplate) =>
  t.status === 'DELETED' ? 'Criar de novo' : 'Criar nova versão';

function detail(c: WaCampaign) {
  if (c.kind === 'automation') return `${c.trigger_label}: ${plural(c.delay_days, 'dia', 'dias')}`;
  if (c.status === 'scheduled' && c.scheduled_at) return `para ${dateTime(c.scheduled_at)}`;
  return c.at ? relative(c.at) : '';
}
function results(c: WaCampaign) {
  const r = c.results;
  if (!r) return '—';
  return (
    [
      r.sent &&
        `${plural(r.sent, 'enviada', 'enviadas')} · ${pct(r.delivered, r.sent)} entregues · ${pct(r.read, r.sent)} lidas`,
      r.waiting && `${r.waiting} na espera`,
      r.failed && plural(r.failed, 'falha', 'falhas'),
      r.skipped && `${r.skipped} de fora`,
    ]
      .filter(Boolean)
      .join(' · ') || '—'
  );
}

/** Campanhas, automações e envio único, só para quem aceitou receber e confirmou o celular. */
export function WaMarketing({
  marketing: m,
  kind: view,
  onKind,
  onPage,
  onTemplate,
  onRecreate,
}: {
  marketing: WaMarketingData;
  /** Tipo de envio da lista, filtrado no ODSign em todas as páginas. */
  kind: string;
  onKind: (kind: string) => void;
  onPage: (list: 'campanhas' | 'pessoas', page: number) => void;
  onTemplate: () => void;
  onRecreate: (t: WaMarketingTemplate) => void;
}) {
  const { canWrite } = useOds();
  const { run } = useMessageAction();
  const ask = useOdsConfirm();
  const [campaign, setCampaign] = useState<CampaignEditing | null>(null);
  const [single, setSingle] = useState<{ templateId: number | null } | null>(null);
  const [viewing, setViewing] = useState<WaMarketingTemplate | null>(null);
  const canBuild = m.templates.some((t) => !t.issue);
  const needsTemplate = canBuild ? undefined : 'Crie um modelo de Marketing e espere a aprovação da Meta.';
  const build = (
    kind: CampaignEditing['kind'],
    source: WaCampaign | null = null,
    duplicate = false,
    templateId: number | null = null,
  ) => setCampaign({ kind, source, duplicate, templateId });
  const move = (c: WaCampaign, to: 'pausar' | 'retomar' | 'cancelar') =>
    run('POST', `/whatsapp/marketing/campanhas/${c.id}/${to}`);

  const cancel = async (c: WaCampaign) => {
    const waiting = c.results?.waiting ?? 0;
    if (
      await ask({
        title: `Cancelar ${c.name}?`,
        body: [
          waiting
            ? `${plural(waiting, 'pessoa que ainda espera não recebe', 'pessoas que ainda esperam não recebem')}. Não dá para retomar depois.`
            : 'Nada mais sai, e não dá para retomar depois.',
        ],
        confirm: c.kind === 'automation' ? 'Cancelar automação' : 'Cancelar campanha',
        danger: true,
      })
    )
      await move(c, 'cancelar');
  };
  const remove = async (c: WaCampaign) => {
    if (
      await ask({
        title: `Excluir ${c.name}?`,
        body: [
          'O resultado dela sai da lista e não volta. As mensagens já enviadas não são apagadas do celular de ninguém.',
        ],
        confirm: 'Excluir',
        danger: true,
      })
    )
      await run('DELETE', `/whatsapp/marketing/campanhas/${c.id}`);
  };
  const drop = async (p: WaMarketingPerson) => {
    if (
      await ask({
        title: `Tirar ${p.name} da lista?`,
        body: ['Deixa de receber novidades agora. Só a própria pessoa pode voltar, aceitando de novo.'],
        confirm: 'Tirar da lista',
        danger: true,
      })
    )
      await run('POST', `/whatsapp/marketing/pessoas/${p.kind}/${p.id}/tirar`);
  };
  const forget = async (p: WaMarketingPerson) => {
    if (
      await ask({
        title: `Excluir os dados de ${p.name}?`,
        body: ['O nome, o celular e o aceite saem da lista e do histórico de mensagens, sem volta.'],
        confirm: 'Excluir',
        danger: true,
      })
    )
      await run('DELETE', `/whatsapp/marketing/pessoas/signer/${p.id}`);
  };

  // Enquanto a lista do tipo escolhido não chega, o que já está na tela também segue o filtro.
  const campaigns = m.campaigns.data.filter((c) => view === 'all' || c.kind === view);
  const campaignColumns: Column<WaCampaign>[] = [
    {
      key: 'name',
      header: 'Nome',
      width: '36%',
      render: (c) => (
        <div>
          <span className="font-medium [overflow-wrap:anywhere]">{c.name}</span>
          <Note>{[c.kind_label, detail(c)].filter(Boolean).join(' · ')}</Note>
          {c.status_detail && <Note tone="warning">{c.status_detail}</Note>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      render: (c) => <OdsBadge tone={TONE[c.status] ?? 'neutral'}>{c.status_label}</OdsBadge>,
    },
    { key: 'results', header: 'Resultado', render: results },
    { key: 'template', header: 'Modelo', hideBelow: 'xl', render: (c) => c.template ?? 'excluído' },
  ];
  const peopleColumns: Column<WaMarketingPerson>[] = [
    {
      key: 'person',
      header: 'Pessoa',
      width: '40%',
      render: (p) => (
        <div>
          <span className="font-medium">{p.name}</span>
          <Note>
            {p.phone} · {p.kind === 'user' ? 'com cadastro' : 'só assinou'}
          </Note>
        </div>
      ),
    },
    { key: 'source', header: 'Onde aceitou', render: (p) => p.source ?? '—' },
    { key: 'at', header: 'Quando', hideBelow: 'lg', render: (p) => (p.at ? dateTime(p.at) : '—') },
  ];
  const templateColumns: Column<WaMarketingTemplate>[] = [
    {
      key: 'name',
      header: 'Modelo',
      width: '50%',
      render: (t) => (
        <div>
          <span className="font-medium [overflow-wrap:anywhere]">{t.name}</span>
          <p className="m-0 line-clamp-2 text-xs text-muted-foreground">{t.preview.body}</p>
          {t.issue && t.status === 'APPROVED' && <Note tone="warning">{t.issue}</Note>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Situação',
      render: (t) => <OdsBadge tone={TEMPLATE_TONE[t.status] ?? 'neutral'}>{t.status_label}</OdsBadge>,
    },
  ];
  const k = m.kpis;
  return (
    <div className="flex flex-col gap-5">
      {!m.enabled ? (
        <Banner title="O marketing está desligado">
          Nada sai, e ninguém vê a opção de receber novidades. Antes de ligar, a Política de privacidade
          precisa prever estas mensagens.
        </Banner>
      ) : (
        m.obstacle && (
          <Banner tone="warning" title="Nada sai agora">
            {m.obstacle}
          </Banner>
        )
      )}
      <OdsKpis
        label="Marketing pelo WhatsApp"
        items={[
          {
            label: 'Aceitaram receber',
            value: k.accepted.toLocaleString('pt-BR'),
            hint: [
              `${k.accepted - k.signers} de ${plural(k.people, 'cadastro com celular confirmado', 'cadastros com celular confirmado')}`,
              k.signers && plural(k.signers, 'que só assinou', 'que só assinaram'),
              k.waiting && `${k.waiting} sem confirmar o celular`,
            ]
              .filter(Boolean)
              .join(' · '),
          },
          {
            label: 'Enviadas em 30 dias',
            value: k.sent.toLocaleString('pt-BR'),
            hint: `${m.sent_today} hoje, de ${m.daily_limit} por dia`,
          },
          { label: 'Lidas', value: pct(k.read, k.sent), hint: `${pct(k.delivered, k.sent)} entregues` },
          {
            label: 'Saíram em 30 dias',
            value: k.left.toLocaleString('pt-BR'),
            hint: 'pela mensagem, pelo perfil ou pela equipe',
          },
        ]}
      />
      <div>
        <Toolbar>
          <Segmented
            ariaLabel="Tipo de envio"
            value={view}
            onChange={onKind}
            options={[
              { value: 'all', label: 'Tudo' },
              { value: 'campaign', label: 'Campanhas' },
              { value: 'automation', label: 'Automações' },
              { value: 'single', label: 'Envios únicos' },
            ]}
          />
          {canWrite && (
            <>
              <Button
                variant="outline"
                disabled={!m.enabled || !canBuild}
                title={m.enabled ? needsTemplate : 'Ligue o marketing nos Ajustes antes.'}
                onClick={() => setSingle({ templateId: null })}
              >
                Envio único
              </Button>
              <Button
                variant="outline"
                disabled={!canBuild}
                title={needsTemplate}
                onClick={() => build('automation')}
              >
                Adicionar automação
              </Button>
              <Button disabled={!canBuild} title={needsTemplate} onClick={() => build('campaign')}>
                Adicionar campanha
              </Button>
            </>
          )}
        </Toolbar>
        <Table
          caption="Campanhas, automações e envios únicos"
          columns={campaignColumns}
          rows={campaigns}
          rowKey={(c) => String(c.id)}
          getRowLabel={(c) => c.name}
          rowMenuLabel={(c) => `Ações para ${c.name}`}
          rowMenu={
            canWrite
              ? (c) => {
                  const kind = c.kind === 'automation' ? 'automation' : 'campaign';
                  return [
                    { label: 'Editar', hidden: !c.editable, onClick: () => build(kind, c) },
                    { label: 'Duplicar', hidden: c.kind === 'single', onClick: () => build(kind, c, true) },
                    {
                      label: 'Pausar',
                      hidden: !running(c) || c.kind === 'single',
                      onClick: () => void move(c, 'pausar'),
                    },
                    {
                      label: 'Retomar',
                      hidden: c.status !== 'paused',
                      onClick: () => void move(c, 'retomar'),
                    },
                    {
                      label: 'Cancelar',
                      hidden: !(running(c) || c.status === 'paused'),
                      onClick: () => void cancel(c),
                    },
                    {
                      label: 'Excluir',
                      danger: true,
                      disabled: running(c),
                      onClick: () => void remove(c),
                    },
                  ];
                }
              : undefined
          }
          empty={
            <EmptyState
              compact
              title={canBuild ? 'Nada por aqui ainda' : 'Comece por um modelo de Marketing'}
              description={
                canBuild
                  ? 'Crie uma campanha para um público ou uma automação que sai sozinha.'
                  : 'A Meta precisa aprovar o texto antes do primeiro envio. Costuma levar de minutos a 24 horas.'
              }
              action={
                !canBuild &&
                canWrite && <AddButton label="Adicionar modelo de Marketing" onClick={onTemplate} />
              }
            />
          }
        />
        <OdsPagination meta={m.campaigns.meta} onPage={(n) => onPage('campanhas', n)} />
      </div>

      <Section title="Quem aceitou">
        <Table
          caption="Pessoas que aceitaram receber"
          columns={peopleColumns}
          rows={m.people.data}
          rowKey={(p) => `${p.kind}-${p.id}`}
          getRowLabel={(p) => p.name}
          rowMenuLabel={(p) => `Ações para ${p.name}`}
          rowMenu={
            canWrite
              ? (p) => [
                  { label: 'Tirar da lista', onClick: () => void drop(p) },
                  {
                    label: 'Excluir dados',
                    danger: true,
                    hidden: p.kind === 'user',
                    onClick: () => void forget(p),
                  },
                ]
              : undefined
          }
          empty={
            <EmptyState
              compact
              title="Ninguém aceitou ainda"
              description="Quem aceita entra aqui sozinho: em Meu perfil, na confirmação do celular ou nos convites na tela, quando ligados."
            />
          }
        />
        <OdsPagination meta={m.people.meta} onPage={(n) => onPage('pessoas', n)} />
      </Section>

      {m.templates.length > 0 && (
        <Section title="Modelos de Marketing">
          <Table
            caption="Modelos de Marketing"
            columns={templateColumns}
            rows={m.templates}
            rowKey={(t) => String(t.id)}
            getRowLabel={(t) => t.name}
            onRowClick={setViewing}
            rowLabel={(t) => `Ver ${t.name}`}
            rowMenuLabel={(t) => `Ações para ${t.name}`}
            rowMenu={(t) => [
              { label: 'Ver modelo', onClick: () => setViewing(t) },
              {
                label: 'Adicionar campanha',
                hidden: !canWrite || !!t.issue,
                onClick: () => build('campaign', null, false, t.id),
              },
              {
                label: 'Adicionar automação',
                hidden: !canWrite || !!t.issue,
                onClick: () => build('automation', null, false, t.id),
              },
              {
                label: 'Envio único',
                hidden: !canWrite || !!t.issue,
                disabled: !m.enabled,
                onClick: () => setSingle({ templateId: t.id }),
              },
              {
                label: recreateLabel(t),
                hidden: !canWrite || !t.recreate,
                onClick: () => onRecreate(t),
              },
            ]}
          />
        </Section>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <Settings marketing={m} />
        <Card title="Quem recebe">
          <ul className="m-0 list-disc space-y-2 pl-5 text-sm text-muted-foreground">
            <li>
              Só quem aceitou e confirmou o celular: em Meu perfil, na confirmação do celular ou nos convites
              na tela, quando ligados.
            </li>
            <li>
              Os números que os clientes digitam para os envelopes e os contatos não entram: quem assina dá o
              próprio número.
            </li>
            <li>Toda mensagem leva o botão Não quero receber, que tira a pessoa da lista na hora.</li>
            <li>
              Se a Meta acusar problema de qualidade, o envio para sozinho, para proteger os convites e os
              códigos.
            </li>
          </ul>
        </Card>
      </div>

      {campaign && <WaCampaignDrawer target={campaign} marketing={m} onClose={() => setCampaign(null)} />}
      {single && (
        <WaSingleSend
          templates={m.templates}
          templateId={single.templateId}
          onClose={() => setSingle(null)}
        />
      )}
      {viewing && (
        <Modal open placement="drawer" title={viewing.name} onClose={() => setViewing(null)}>
          <div className="flex flex-col gap-5">
            <OdsBadge tone={TEMPLATE_TONE[viewing.status] ?? 'neutral'}>{viewing.status_label}</OdsBadge>
            {viewing.issue && <p className="m-0 text-sm text-muted-foreground">{viewing.issue}</p>}
            <WaPreview preview={viewing.preview} />
          </div>
        </Modal>
      )}
    </div>
  );
}

function Settings({ marketing: m }: { marketing: WaMarketingData }) {
  const { canWrite } = useOds();
  const { run, pending, errors } = useMessageAction();
  const saved = {
    enabled: m.enabled,
    invites: m.invites,
    daily_limit: String(m.daily_limit),
    min_days: String(m.min_days),
  };
  const [draft, setDraft] = useState<Partial<typeof saved>>({});
  const form = { ...saved, ...draft };
  const set = (patch: Partial<typeof saved>) => setDraft((d) => ({ ...d, ...patch }));
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const save = async () => {
    const ok = await run('PUT', '/whatsapp/marketing', {
      enabled: form.enabled,
      invites: form.invites,
      daily_limit: form.daily_limit ? Number(form.daily_limit) : null,
      min_days: form.min_days ? Number(form.min_days) : null,
    });
    if (ok) setDraft({});
  };
  return (
    <Card
      title="Ajustes"
      footer={
        canWrite && (
          <SaveBar dirty={dirty} loading={pending} onSave={() => void save()} onReset={() => setDraft({})} />
        )
      }
    >
      <Fields>
        <div>
          <Switch
            checked={form.enabled}
            disabled={!canWrite}
            onChange={(enabled) => set({ enabled })}
            label="Marketing pelo WhatsApp"
          />
          <Note>
            Libera os envios e a opção de receber novidades em Meu perfil e na confirmação do celular.
          </Note>
        </div>
        <div>
          <Switch
            checked={form.invites}
            disabled={!canWrite || !form.enabled}
            onChange={(invites) => set({ invites })}
            label="Convites na tela"
          />
          <Note>
            Pergunta no Início, no cadastro e depois de assinar se a pessoa quer receber. Nenhuma mensagem é
            enviada para isso.
          </Note>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Mensagens por dia"
            error={errors.daily_limit}
            hint="O limite do número na Meta é dividido com os convites."
          >
            <TextInput
              type="number"
              min={1}
              max={10000}
              value={form.daily_limit}
              onChange={(e) => set({ daily_limit: e.target.value })}
            />
          </Field>
          <Field label="Dias entre mensagens" error={errors.min_days} hint="Para a mesma pessoa.">
            <TextInput
              type="number"
              min={1}
              max={90}
              value={form.min_days}
              onChange={(e) => set({ min_days: e.target.value })}
            />
          </Field>
        </div>
      </Fields>
    </Card>
  );
}
