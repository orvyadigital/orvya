import { useId, useMemo, useState } from 'react';
import { Button, Card, Field, MoneyInput, Select, TextInput } from '@orvya/ui';
import { money, todayIso } from '@/lib/format';
import { useOds, useOdsAction } from '../client';
import { monthLabel } from './common';

export interface AdSpend {
  month: string;
  sources: { source: string; value: number }[];
}

/** Gasto com anúncios por mês e fonte (o mesmo texto do utm_source), para o custo por conta e por cliente. */
export function AdSpendCard({ spend }: { spend: AdSpend[] }) {
  const { canWrite } = useOds();
  const { run, pending, errors } = useOdsAction();
  const formId = useId();
  // Os últimos 24 meses, do atual para trás.
  const months = useMemo(() => {
    const [year, month] = todayIso().split('-').map(Number);
    return Array.from({ length: 24 }, (_, i) =>
      new Date(Date.UTC(year, month - 1 - i, 1)).toISOString().slice(0, 7),
    );
  }, []);
  const [form, setForm] = useState({ month: months[0], source: '', value: '' });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const submit = async () => {
    if (await run('PUT', '/origem/gasto', form)) set({ source: '', value: '' });
  };
  return (
    <Card
      title="Gasto com anúncios"
      meta="Por mês e fonte (o texto do utm_source), para o custo por conta e por cliente."
      footer={
        canWrite && (
          <Button type="submit" form={formId} loading={pending} className="ml-auto">
            Salvar gasto
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-5">
        {canWrite && (
          <form
            id={formId}
            noValidate
            className="grid gap-4 sm:grid-cols-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!pending) void submit();
            }}
          >
            <Field label="Mês" required error={errors.month}>
              <Select
                value={form.month}
                onChange={(e) => set({ month: e.target.value })}
                options={months.map((m) => ({ value: m, label: monthLabel(m, 'short') }))}
              />
            </Field>
            <Field label="Fonte" required error={errors.source}>
              <TextInput
                maxLength={100}
                placeholder="google"
                value={form.source}
                onChange={(e) => set({ source: e.target.value })}
              />
            </Field>
            <Field label="Valor" required error={errors.value} hint="Zero apaga.">
              <MoneyInput value={form.value} onChange={(value) => set({ value: value ?? '' })} />
            </Field>
          </form>
        )}
        {spend.length > 0 ? (
          <dl className="m-0 flex flex-col gap-3 text-sm">
            {spend.map((m) => (
              <div key={m.month}>
                <dt className="font-medium">{monthLabel(m.month)}</dt>
                <dd className="m-0 text-muted-foreground">
                  {m.sources.map((s) => `${s.source} ${money(s.value)}`).join(' · ')}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          !canWrite && <p className="m-0 text-sm text-muted-foreground">Nenhum gasto informado ainda.</p>
        )}
      </div>
    </Card>
  );
}
