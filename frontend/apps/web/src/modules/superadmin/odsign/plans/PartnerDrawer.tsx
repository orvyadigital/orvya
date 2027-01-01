import { useState } from 'react';
import { CopyButton, Field, masks, PercentInput, Select, Textarea, TextInput } from '@orvya/ui';
import { useOdsAction } from '../client';
import { odsPhoneField } from '../shared/drawers';
import { RecordDrawer } from './common';
import type { OdsPartner, PartnersProps } from './types';

/** Cadastro do parceiro, com o link de indicação pronto para copiar. */
export function PartnerDrawer({
  partner,
  coupons,
  onClose,
}: {
  partner: OdsPartner | null;
  coupons: PartnersProps['coupons'];
  onClose: () => void;
}) {
  const { run, pending, errors } = useOdsAction();
  const [form, setForm] = useState({
    name: partner?.name ?? '',
    document: masks.cpfCnpj(partner?.document ?? ''),
    email: partner?.email ?? '',
    phone: odsPhoneField(partner?.phone),
    code: partner?.code ?? '',
    coupon_id: partner?.coupon_id ? String(partner.coupon_id) : '',
    commission_pct: partner ? partner.commission_pct.toFixed(2) : '',
    status: partner?.status ?? 'active',
    notes: partner?.notes ?? '',
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const submit = async () => {
    const body = { ...form, coupon_id: form.coupon_id ? Number(form.coupon_id) : null };
    const saved = partner
      ? await run('PUT', `/planos/parceiros/${partner.id}`, body)
      : await run('POST', '/planos/parceiros', body);
    if (saved) onClose();
  };
  return (
    <RecordDrawer
      title={partner ? `Editar parceiro · ${partner.name}` : 'Novo parceiro'}
      confirmLabel="Salvar"
      loading={pending}
      onSave={() => void submit()}
      onClose={onClose}
      after={
        partner && (
          <Field label="Link do parceiro">
            <TextInput
              readOnly
              value={partner.link}
              trailingActions={
                <CopyButton
                  iconOnly
                  text={partner.link}
                  label="Copiar o link do parceiro"
                  message="Link copiado."
                />
              }
            />
          </Field>
        )
      }
    >
      <Field label="Nome" required error={errors.name}>
        <TextInput maxLength={150} value={form.name} onChange={(e) => set({ name: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="CPF ou CNPJ" error={errors.document}>
          <TextInput
            value={form.document}
            onChange={(e) => set({ document: masks.cpfCnpj(e.target.value) })}
          />
        </Field>
        <Field label="Celular" error={errors.phone}>
          <TextInput
            type="tel"
            value={form.phone}
            onChange={(e) => set({ phone: masks.phoneWithDdi(e.target.value) })}
          />
        </Field>
      </div>
      <Field label="E-mail" error={errors.email}>
        <TextInput type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Código do link"
          required
          error={errors.code}
          hint="Vai no link e na origem do cadastro."
        >
          <TextInput
            autoComplete="off"
            spellCheck={false}
            maxLength={30}
            value={form.code}
            onChange={(e) => set({ code: e.target.value.toUpperCase().replace(/\s+/g, '') })}
          />
        </Field>
        <Field
          label="Comissão"
          required
          error={errors.commission_pct}
          hint="Sobre os pagamentos confirmados."
        >
          <PercentInput
            value={form.commission_pct}
            onChange={(value) => set({ commission_pct: value ?? '' })}
          />
        </Field>
      </div>
      <Field
        label="Cupom ligado"
        error={errors.coupon_id}
        hint="Aplicado às contas que chegam pelo link do parceiro."
      >
        <Select
          value={form.coupon_id}
          onChange={(e) => set({ coupon_id: e.target.value })}
          placeholder="Sem cupom"
          options={coupons.map((c) => ({ value: String(c.value), label: c.label }))}
        />
      </Field>
      <Field label="Situação" error={errors.status}>
        <Select
          value={form.status}
          onChange={(e) => set({ status: e.target.value === 'inactive' ? 'inactive' : 'active' })}
          options={[
            { value: 'active', label: 'Ativo' },
            { value: 'inactive', label: 'Inativo (o link deixa de atribuir contas)' },
          ]}
        />
      </Field>
      <Field label="Observações" error={errors.notes}>
        <Textarea
          rows={3}
          maxLength={2000}
          value={form.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </Field>
    </RecordDrawer>
  );
}
