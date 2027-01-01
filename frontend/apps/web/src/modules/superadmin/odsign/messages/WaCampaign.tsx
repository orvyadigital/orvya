import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Autocomplete,
  Banner,
  Button,
  CalendarInput,
  Checkbox,
  Field,
  FormModal,
  Segmented,
  Select,
  TextInput,
  useToast,
  type AcOption,
} from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { plural, todayIso } from '@/lib/format';
import { ODS_KEY, odsData, useOdsJson, type OdsResult } from '../client';
import { Note, useMessageAction } from './shared';
import { marketingOptions, type WaCampaign, type WaMarketingData, type WaMarketingTemplate } from './types';
import { WaPreview } from './WaPreview';

export interface CampaignEditing {
  kind: 'campaign' | 'automation';
  source: WaCampaign | null;
  duplicate: boolean;
  /** Modelo com que abre, quando se parte dele. */
  templateId: number | null;
}

const only = (usable: WaMarketingTemplate[], id: number | null | undefined) =>
  usable.find((t) => t.id === id)?.id ?? (usable.length === 1 ? usable[0].id : null);

/** Montar uma campanha (um público, uma vez) ou uma automação (cada pessoa, dias depois de um acontecimento). */
export function WaCampaignDrawer({
  target: { kind: startKind, source, duplicate, templateId },
  marketing: m,
  onClose,
}: {
  target: CampaignEditing;
  marketing: WaMarketingData;
  onClose: () => void;
}) {
  const toast = useToast();
  const client = useQueryClient();
  const usable = m.templates.filter((t) => !t.issue);
  const editing = !!source && !duplicate;
  const kind = source && source.kind !== 'single' ? source.kind : startKind;
  const automation = kind === 'automation';
  const [form, setForm] = useState(() => ({
    name: source ? (duplicate ? `${source.name} (cópia)`.slice(0, 120) : source.name) : '',
    template_id: only(usable, source ? source.template_id : templateId),
    segment: source?.segment ?? 'all',
    plan_id: source?.plan_id ?? null,
    admins: source?.admins ?? false,
    trigger: source?.trigger ?? 'welcome',
    delay_days: String(source?.delay_days ?? 0),
    when: (editing && source?.status === 'scheduled' ? 'schedule' : 'now') as 'now' | 'schedule',
    date: (editing && source?.date) || '',
    hour: (editing ? source?.hour : null) ?? 10,
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<'draft' | 'go' | null>(null);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const audience = useOdsJson<{ total: number }>('/whatsapp/marketing/publico', {
    segment: form.segment,
    plan_id: form.plan_id,
    admins: form.admins ? 1 : 0,
  });
  const total = audience.data?.total;
  const days = Math.ceil((total ?? 0) / Math.max(1, m.daily_limit));
  const people = plural(total ?? 0, 'pessoa', 'pessoas');
  const reach = audience.isError
    ? 'Não foi possível contar as pessoas agora. A campanha pode ser montada do mesmo jeito.'
    : total === undefined
      ? 'Contando as pessoas…'
      : automation
        ? `${people} no público hoje. Só entra quem completar o prazo depois de a automação ser ativada.`
        : `${people}${days > 1 ? `, em cerca de ${days} dias com o limite de ${m.daily_limit} por dia` : ''}.`;
  const template = m.templates.find((t) => t.id === form.template_id);
  const [from, to] = m.hours;
  const hours = Array.from({ length: Math.max(0, to - from) }, (_, i) => ({
    value: String(from + i),
    label: `${from + i}h`,
  }));

  const submit = async (as: 'draft' | 'go') => {
    if (pending) return;
    setPending(as);
    setErrors({});
    const body = {
      ...form,
      kind,
      date: form.date || null,
      delay_days: form.delay_days === '' ? null : Number(form.delay_days),
      when: as === 'draft' ? 'draft' : automation ? 'now' : form.when,
    };
    const id = toast.loading('Enviando ao ODSign…');
    const reload = () => void client.invalidateQueries({ queryKey: ODS_KEY });
    try {
      const url = odsData(`/whatsapp/marketing/campanhas${editing && source ? `/${source.id}` : ''}`);
      const result =
        editing && source ? await api.put<OdsResult>(url, body) : await api.post<OdsResult>(url, body);
      toast.success(result.message ?? 'Campanha salva.', { id });
      reload();
      onClose();
    } catch (e) {
      const message = errorMessage(e);
      // O início foi recusado, mas o rascunho já existe no ODSign: outro envio daqui criaria uma cópia.
      const saved = message.startsWith('Salva como rascunho');
      if (saved) toast.warning(message, { id });
      else toast.error(message, { id });
      if (e instanceof ApiError) setErrors(e.fieldErrors);
      reload();
      if (saved) onClose();
    } finally {
      setPending(null);
    }
  };
  const incomplete = !form.template_id || !form.name.trim();
  return (
    <FormModal
      open
      placement="drawer"
      size="wide"
      title={`${editing ? 'Editar' : 'Nova'} ${automation ? 'automação' : 'campanha'}`}
      confirmLabel={automation ? 'Ativar' : form.when === 'schedule' ? 'Agendar' : 'Enviar'}
      loading={pending === 'go'}
      disabled={incomplete || pending === 'draft' || (!automation && form.when === 'schedule' && !form.date)}
      footerStart={
        <Button
          variant="outline"
          loading={pending === 'draft'}
          disabled={incomplete || pending === 'go'}
          onClick={() => void submit('draft')}
        >
          Salvar rascunho
        </Button>
      }
      onClose={onClose}
      onConfirm={() => void submit('go')}
    >
      {!usable.length && (
        <Banner tone="warning">
          Nenhum modelo de Marketing aprovado pela Meta. Crie um e espere a aprovação para enviar.
        </Banner>
      )}
      <Field label="Nome" required error={errors.name} hint="Só a equipe vê.">
        <TextInput maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      {automation && (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Field label="Quando enviar" error={errors.trigger}>
              <Select
                value={form.trigger}
                options={m.triggers}
                onChange={(e) => set({ trigger: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Dias depois" required error={errors.delay_days}>
            <TextInput
              type="number"
              min={0}
              max={365}
              value={form.delay_days}
              onChange={(e) => set({ delay_days: e.target.value })}
            />
          </Field>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Público" error={errors.segment}>
          <Select
            value={form.segment}
            options={m.segments}
            onChange={(e) => set({ segment: e.target.value })}
          />
        </Field>
        <Field label="Plano" error={errors.plan_id}>
          <Select
            value={form.plan_id ? String(form.plan_id) : ''}
            placeholder="Todos os planos"
            options={m.plans.map((p) => ({ value: String(p.value), label: p.label }))}
            onChange={(e) => set({ plan_id: e.target.value ? Number(e.target.value) : null })}
          />
        </Field>
      </div>
      <Checkbox
        label="Só os administradores das contas"
        checked={form.admins}
        onCheckedChange={(v) => set({ admins: v === true })}
      />
      <p className="m-0 text-sm text-muted-foreground" aria-live="polite">
        {reach}
      </p>
      <Field label="Modelo" required error={errors.template_id}>
        <Select
          value={form.template_id ? String(form.template_id) : ''}
          placeholder="Escolha o modelo"
          options={marketingOptions(m.templates)}
          onChange={(e) => set({ template_id: e.target.value ? Number(e.target.value) : null })}
        />
      </Field>
      {template && <WaPreview preview={template.preview} />}
      {!automation && (
        <Field label="Envio">
          <Segmented
            ariaLabel="Envio"
            value={form.when}
            onChange={(when) => set({ when })}
            options={[
              { value: 'now', label: 'Agora' },
              { value: 'schedule', label: 'Agendar' },
            ]}
          />
        </Field>
      )}
      {!automation && form.when === 'schedule' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Data" required error={errors.date}>
            <CalendarInput
              type="date"
              min={todayIso()}
              value={form.date}
              onChange={(date) => set({ date })}
            />
          </Field>
          <Field label="Hora (Brasília)" error={errors.hour}>
            <Select
              value={String(form.hour)}
              options={hours}
              onChange={(e) => set({ hour: Number(e.target.value) })}
            />
          </Field>
        </div>
      )}
      <Note>
        As mensagens saem aos poucos, das {from}h às {to}h de Brasília. Quem recebeu outra há menos de{' '}
        {plural(m.min_days, 'dia', 'dias')} fica de fora.
      </Note>
    </FormModal>
  );
}

interface FoundPerson {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
}
const findPeople = async (q: string): Promise<AcOption[]> =>
  q.trim().length < 2
    ? []
    : (await api.get<FoundPerson[]>(odsData('/whatsapp/marketing/pessoas'), { q })).map((p) => ({
        id: p.id,
        label: p.name,
        sublabel: [p.email ?? 'Assinou um documento, sem cadastro', p.phone].filter(Boolean).join(' · '),
      }));

/** Envio único: um modelo de Marketing, na hora, para uma pessoa que aceitou receber. */
export function WaSingleSend({
  templates,
  templateId,
  onClose,
}: {
  templates: WaMarketingTemplate[];
  templateId: number | null;
  onClose: () => void;
}) {
  const { run, pending, errors } = useMessageAction();
  const usable = templates.filter((t) => !t.issue);
  const [person, setPerson] = useState<AcOption | null>(null);
  const [chosen, setChosen] = useState(only(usable, templateId));
  const template = usable.find((t) => t.id === chosen);
  return (
    <FormModal
      open
      title="Envio único"
      confirmLabel="Enviar agora"
      loading={pending}
      disabled={!person || !chosen}
      onClose={onClose}
      onConfirm={() =>
        void run('POST', '/whatsapp/marketing/enviar', { person: person?.id, template_id: chosen }).then(
          (ok) => ok && onClose(),
        )
      }
    >
      <Field
        label="Pessoa"
        required
        error={errors.person}
        hint={person?.sublabel ?? 'Nome, e-mail ou celular. Só aparece quem aceitou receber.'}
      >
        <Autocomplete value={person} onChange={setPerson} load={findPeople} minChars={2} />
      </Field>
      <Field label="Modelo" required error={errors.template_id}>
        <Select
          value={chosen ? String(chosen) : ''}
          placeholder="Escolha o modelo"
          options={marketingOptions(templates)}
          onChange={(e) => setChosen(e.target.value ? Number(e.target.value) : null)}
        />
      </Field>
      {template && <WaPreview preview={template.preview} />}
    </FormModal>
  );
}
