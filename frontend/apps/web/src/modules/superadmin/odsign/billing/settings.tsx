import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, Field, StatusDot, Switch, TextInput } from '@orvya/ui';
import { money, plural } from '@/lib/format';
import { useOds, useOdsAction } from '../client';
import { odsPath } from '../paths';
import { SaveBar } from '../ui';

// As abas de ajuste de Cobranças: quando os envios param por atraso e os lembretes por SMS.

export function OverdueTab({
  days,
  overdueCount,
  overdueValue,
  gatewayActive,
}: {
  days: number;
  overdueCount: number;
  overdueValue: number;
  gatewayActive: boolean;
}) {
  const { canWrite } = useOds();
  const { run, pending, errors, setErrors } = useOdsAction();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? String(days);
  const save = async () => {
    if (await run('PUT', '/cobrancas/config', { overdue_days: value === '' ? null : Number(value) }))
      setDraft(null);
  };
  return (
    <div className="grid items-start gap-5 xl:grid-cols-3">
      <Card
        title="Conta em atraso"
        wrapperClassName="xl:col-span-2"
        footer={
          canWrite && (
            <SaveBar
              dirty={value !== String(days)}
              loading={pending}
              onSave={() => void save()}
              onReset={() => {
                setDraft(null);
                setErrors({});
              }}
            />
          )
        }
      >
        <p className="mt-0 text-sm text-muted-foreground">
          O envio para depois destes dias de atraso e volta sozinho quando não restar cobrança vencida.
          Entrar, ver e baixar continuam.
        </p>
        <Field
          label="Dias de atraso para parar os envios"
          hint="0 desliga. O aviso por e-mail sai 3 dias antes."
          error={errors.overdue_days}
          className="max-w-xs"
        >
          <TextInput
            type="number"
            min={0}
            max={120}
            disabled={!canWrite}
            value={value}
            onChange={(e) => setDraft(e.target.value)}
          />
        </Field>
        <p className="mt-4 mb-0 text-sm text-muted-foreground">
          Contas suspensas pela equipe e a conta da própria equipe ficam de fora.
        </p>
      </Card>
      <Card
        title="Situação atual"
        rows={[
          ['Parar os envios', days ? `após ${plural(days, 'dia', 'dias')}` : 'desligado'],
          ['Cobranças vencidas', overdueCount.toLocaleString('pt-BR')],
          ['Valor vencido', money(overdueValue)],
          ['Meio de pagamento', gatewayActive ? 'ativo' : 'desligado'],
        ]}
      >
        <p className="m-0 text-sm text-muted-foreground">
          A verificação roda sozinha todo dia. Antes de parar os envios, cada cobrança é conferida no meio de
          pagamento: sem resposta dele, a conta fica para o dia seguinte.
        </p>
      </Card>
    </div>
  );
}

interface Readiness {
  ready: boolean;
  issues: string[];
}
export interface ReminderSettings {
  before_enabled: boolean;
  before_days: number[];
  overdue_enabled: boolean;
  overdue_days: number[];
  before_ready: Readiness;
  overdue_ready: Readiness;
  sent_month: number;
  skipped_month: number;
}
const BEFORE = [1, 2, 3, 5, 7, 10, 15];
const AFTER = [1, 2, 3, 5, 7, 10, 15, 30];
const inOrder = (days: number[]) => [...new Set(days)].sort((a, b) => a - b);

/** Os dias em botões de ligar e desligar, até `max` escolhidos. */
function DayPicker({
  label,
  options,
  value,
  max,
  hint,
  error,
  disabled,
  onChange,
}: {
  label: string;
  options: number[];
  value: number[];
  max: number;
  hint: string;
  error?: string;
  disabled: boolean;
  onChange: (days: number[]) => void;
}) {
  return (
    <Field label={label} hint={hint} error={error}>
      <div role="group" aria-label={label} className="flex flex-wrap gap-2">
        {options.map((day) => {
          const on = value.includes(day);
          return (
            <Button
              key={day}
              size="sm"
              variant={on ? 'default' : 'outline'}
              aria-pressed={on}
              disabled={disabled || (!on && value.length >= max)}
              onClick={() => onChange(on ? value.filter((d) => d !== day) : inOrder([...value, day]))}
            >
              {plural(day, 'dia', 'dias')}
            </Button>
          );
        })}
      </div>
    </Field>
  );
}

const ReadyText = ({ state }: { state: Readiness }) => (
  <span>
    <StatusDot tone={state.ready ? 'success' : 'warning'} /> {state.ready ? 'pronto' : 'indisponível'}
    {!state.ready && (
      <span className="block text-xs text-muted-foreground">
        {state.issues[0] ?? 'Ainda não dá para enviar.'}
      </span>
    )}
  </span>
);

export function RemindersTab({ reminders: r }: { reminders: ReminderSettings }) {
  const { has, canWrite } = useOds();
  const { run, pending, errors, setErrors } = useOdsAction();
  const saved = {
    before_enabled: r.before_enabled,
    before_days: inOrder(r.before_days),
    overdue_enabled: r.overdue_enabled,
    overdue_days: inOrder(r.overdue_days),
  };
  const [draft, setDraft] = useState<Partial<typeof saved>>({});
  const form = { ...saved, ...draft };
  const set = (patch: Partial<typeof saved>) => setDraft((d) => ({ ...d, ...patch }));
  const save = async () => {
    if (await run('PUT', '/cobrancas/lembretes', form)) setDraft({});
  };
  return (
    <div className="grid items-start gap-5 xl:grid-cols-3">
      <Card
        title="Lembretes por SMS"
        wrapperClassName="xl:col-span-2"
        footer={
          canWrite && (
            <SaveBar
              dirty={JSON.stringify(form) !== JSON.stringify(saved)}
              loading={pending}
              onSave={() => void save()}
              onReset={() => {
                setDraft({});
                setErrors({});
              }}
            />
          )
        }
      >
        <p className="mt-0 text-sm text-muted-foreground">
          Para os administradores da conta, uma vez por fatura em cada dia escolhido.
        </p>
        <div className="divide-y divide-border">
          <section aria-label="Antes do vencimento" className="flex flex-col gap-3 pb-5">
            <Switch
              label="Antes do vencimento"
              checked={form.before_enabled}
              disabled={!canWrite}
              onChange={(v) => set({ before_enabled: v })}
            />
            <p className="m-0 text-sm text-muted-foreground">
              Faturas em aberto, menos as do cartão, que são cobradas sozinhas.
            </p>
            {form.before_enabled && (
              <DayPicker
                label="Dias antes do vencimento"
                options={inOrder([...BEFORE, ...r.before_days])}
                value={form.before_days}
                max={5}
                hint="Até 5 lembretes por fatura. Ex.: 3 e 1 dia antes."
                error={errors.before_days}
                disabled={!canWrite}
                onChange={(days) => set({ before_days: days })}
              />
            )}
          </section>
          <section aria-label="Em atraso" className="flex flex-col gap-3 pt-5">
            <Switch
              label="Em atraso (inadimplência)"
              checked={form.overdue_enabled}
              disabled={!canWrite}
              onChange={(v) => set({ overdue_enabled: v })}
            />
            <p className="m-0 text-sm text-muted-foreground">
              Todas as formas de pagamento, inclusive cartão recusado.
            </p>
            {form.overdue_enabled && (
              <DayPicker
                label="Dias de atraso"
                options={inOrder([...AFTER, ...r.overdue_days])}
                value={form.overdue_days}
                max={6}
                hint="Até 6 avisos por fatura, enquanto ela estiver em aberto. Ex.: 1, 3 e 7 dias depois do vencimento."
                error={errors.overdue_days}
                disabled={!canWrite}
                onChange={(days) => set({ overdue_days: days })}
              />
            )}
          </section>
        </div>
      </Card>
      <Card
        title="Situação"
        rows={[
          ['Antes do vencimento', <ReadyText key="before" state={r.before_ready} />],
          ['Em atraso', <ReadyText key="overdue" state={r.overdue_ready} />],
          ['Enviados no mês', r.sent_month.toLocaleString('pt-BR')],
          ['Sem celular do administrador', r.skipped_month.toLocaleString('pt-BR')],
        ]}
      >
        <p className="m-0 text-sm text-muted-foreground">
          Saem todo dia às 9h de Brasília, para os administradores com celular (os confirmados primeiro). Não
          contam na cota de SMS do plano.
        </p>
        {has('integrations') && (
          <Link to={odsPath.sms({ tab: 'actions' })} className="text-sm">
            Editar os textos em SMS › Mensagens
          </Link>
        )}
      </Card>
    </div>
  );
}
