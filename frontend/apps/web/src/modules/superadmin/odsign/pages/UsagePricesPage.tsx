import { useState } from 'react';
import { Card, DescriptionList, EmptyState, Field, RowMenu, TextInput, type MenuItem } from '@orvya/ui';
import { AddButton } from '@/components/AddButton';
import { date, money, plural } from '@/lib/format';
import { useOds, useOdsAction, useOdsPage } from '../client';
import { OdsBadge, OdsLoad, SaveBar } from '../ui';
import { useOdsAsk } from '../shared/actions';
import { numberOrNull } from '../plans/common';
import { PlansHeader } from '../plans/PlansHeader';
import { UsagePriceDrawer } from '../plans/UsagePriceDrawer';
import type { UsagePrice, UsageProps, UsageTier } from '../plans/types';

const STATUS = {
  current: { label: 'Em vigor', tone: 'success' },
  scheduled: { label: 'Agendada', tone: 'info' },
  past: { label: 'Encerrada', tone: 'neutral' },
} as const;

const range = (tiers: UsageTier[], i: number) => {
  const from = i === 0 ? 1 : (tiers[i - 1].up_to ?? 0) + 1;
  return tiers[i].up_to === null ? `Do ${from}º em diante` : `Do ${from}º ao ${tiers[i].up_to}º`;
};
const free = (p: UsagePrice) =>
  p.free_envelopes && p.free_months
    ? `${plural(p.free_envelopes, 'envelope grátis', 'envelopes grátis')} por mês ${p.free_months === 1 ? 'no primeiro mês' : `nos primeiros ${p.free_months} meses`} da conta`
    : 'Sem envelopes grátis';

function PriceCard({ price: p, onEdit }: { price: UsagePrice; onEdit: () => void }) {
  const { canWrite } = useOds();
  const { askRun } = useOdsAsk();
  const remove = () =>
    void askRun(
      {
        title: 'Excluir esta tabela de preços?',
        details: [{ label: 'Início', value: date(p.starts_on) }],
        body: ['Continuam valendo os preços da tabela anterior.', 'Não dá para desfazer.'],
        confirm: 'Excluir',
        danger: true,
      },
      'DELETE',
      `/planos/uso/${p.id}`,
    );
  const menu: MenuItem[] = [
    { label: 'Editar', onClick: onEdit },
    { label: 'Excluir', danger: true, hidden: p.status !== 'scheduled', onClick: remove },
  ];
  return (
    <Card
      title={`A partir de ${date(p.starts_on)}`}
      meta={<OdsBadge tone={STATUS[p.status].tone}>{STATUS[p.status].label}</OdsBadge>}
      action={
        p.editable &&
        canWrite && <RowMenu items={menu} label={`Ações para a tabela de ${date(p.starts_on)}`} />
      }
    >
      <DescriptionList
        inline
        items={[
          ...p.tiers.map((t, i): [string, string] => [range(p.tiers, i), money(t.price)]),
          ['Excedente, por envelope', money(p.overage_price)],
          ['Link curto criado', money(p.link_price)],
          ['Final personalizado, por mês', money(p.custom_link_price)],
        ]}
      />
      <div className="mt-4 flex flex-col gap-1 border-0 border-t border-solid border-border pt-3 text-xs text-muted-foreground">
        <p className="m-0">{free(p)}</p>
        <p className="m-0">Fatura abaixo de {money(p.minimum)} acumula para o mês seguinte</p>
        <p className="m-0">
          Envelopes no mês, sem os grátis:{' '}
          {p.examples.map((e) => `${e.envelopes} = ${money(e.total)}`).join(' · ')}
        </p>
      </div>
    </Card>
  );
}

/** Tetos das contas novas, até a primeira fatura paga. */
function NewAccountCaps({ cap, linkCap }: { cap: number; linkCap: number }) {
  const { canWrite } = useOds();
  const { run, pending, errors, setErrors } = useOdsAction();
  const [draft, setDraft] = useState<{ cap?: string; link_cap?: string }>({});
  const values = { cap: draft.cap ?? String(cap), link_cap: draft.link_cap ?? String(linkCap) };
  return (
    <Card
      title="Contas novas"
      meta="Limites por mês até a conta pagar a primeira fatura. O cliente os vê. Para uma conta só, use os limites próprios dela."
      footer={
        canWrite && (
          <SaveBar
            dirty={values.cap !== String(cap) || values.link_cap !== String(linkCap)}
            loading={pending}
            onReset={() => {
              setDraft({});
              setErrors({});
            }}
            onSave={() =>
              void run('PUT', '/planos/uso/limite', {
                cap: numberOrNull(values.cap),
                link_cap: numberOrNull(values.link_cap),
              })
            }
          />
        )
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Envelopes por mês" error={errors.cap}>
          <TextInput
            type="number"
            min={1}
            disabled={!canWrite}
            value={values.cap}
            onChange={(e) => setDraft((d) => ({ ...d, cap: e.target.value }))}
          />
        </Field>
        <Field label="Links curtos por mês" error={errors.link_cap}>
          <TextInput
            type="number"
            min={1}
            disabled={!canWrite}
            value={values.link_cap}
            onChange={(e) => setDraft((d) => ({ ...d, link_cap: e.target.value }))}
          />
        </Field>
      </div>
    </Card>
  );
}

/** Preços do Pague pelo uso: faixas, envelopes grátis, excedente e links curtos, sempre a partir de um dia 1º. */
export default function UsagePricesPage() {
  const q = useOdsPage<UsageProps>('/planos/uso');
  const { canWrite } = useOds();
  const [editing, setEditing] = useState<UsagePrice | 'new' | null>(null);
  return (
    <>
      <PlansHeader
        page="usage"
        actions={
          canWrite && q.data && <AddButton label="Adicionar tabela" onClick={() => setEditing('new')} />
        }
      />
      <OdsLoad query={q}>
        {(p) => (
          <>
            <p className="mt-0 mb-5 max-w-3xl text-sm text-muted-foreground">
              Os preços do plano Pague pelo uso, com os links curtos, e do excedente dos planos com
              mensalidade. Mudam sempre num dia 1º, e uma fatura já fechada nunca muda.
              {p.inUse &&
                ` Há clientes usando: aumento de preço pede ${p.noticeDays} dias de aviso, e o e-mail aos administradores sai quando você salva a tabela.`}
            </p>
            {p.prices.length ? (
              <div className="grid items-start gap-5 md:grid-cols-2 2xl:grid-cols-3">
                {p.prices.map((price) => (
                  <PriceCard key={price.id} price={price} onEdit={() => setEditing(price)} />
                ))}
              </div>
            ) : (
              <EmptyState compact title="Nenhuma tabela de preços cadastrada" />
            )}
            <div className="mt-5 max-w-3xl">
              <NewAccountCaps cap={p.newAccountCap} linkCap={p.newAccountLinkCap} />
            </div>
            {editing && (
              <UsagePriceDrawer
                price={editing === 'new' ? null : editing}
                prices={p.prices}
                firstMonth={p.firstMonth}
                maxTiers={p.maxTiers}
                onClose={() => setEditing(null)}
              />
            )}
          </>
        )}
      </OdsLoad>
    </>
  );
}
