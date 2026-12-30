import { CONTACT_EMAIL_TYPE_LABEL, CONTACT_PHONE_TYPE_LABEL } from '@orvya/shared';
import { MaskField, TextField } from '@/components/Field';
import { TypedRow } from '@/components/FieldCard';
import { SelectField } from '@/components/Select';
import { DuplicateWarning, type Duplicates } from './Duplicates';
import { optionsOf } from './IdentityFields';
import { Repeatable } from './Repeatable';
import { newEmail, newPhone, newSite, rowErrors, type ContactForm } from './values';

const PHONE_TYPES = optionsOf(CONTACT_PHONE_TYPE_LABEL);
export const PLACE_TYPES = optionsOf(CONTACT_EMAIL_TYPE_LABEL);

/** Um tipo que esta versão não conhece continua no campo, com o próprio código. */
export const withCurrent = (options: { value: string; label: string }[], value: string) =>
  options.some((option) => option.value === value) ? options : [...options, { value, label: value }];

/** Telefones, e-mails e sites. */
export function ChannelFields({ form, duplicates }: { form: ContactForm; duplicates: Duplicates }) {
  const { values, set, errors } = form;
  const { phones, emails, websites } = values;
  return (
    <>
      <Repeatable
        title="Telefones"
        noun="telefone"
        addLabel="Adicionar telefone"
        rows={phones}
        max={20}
        onAdd={() => set({ phones: [...phones, newPhone()] })}
        onRemove={(row) => set({ phones: phones.filter((other) => other !== row) })}
      >
        {(row) => {
          const change = (patch: Partial<typeof row>) =>
            set({ phones: phones.map((other) => (other === row ? { ...row, ...patch } : other)) });
          return (
            <>
              <TypedRow
                type={
                  <SelectField
                    label="Tipo"
                    sheetTitle="Tipo de telefone"
                    value={row.type}
                    onChange={(type) => type && change({ type })}
                    options={withCurrent(PHONE_TYPES, row.type)}
                  />
                }
              >
                <MaskField
                  mask="phone"
                  label="Número"
                  required
                  value={row.number}
                  onChangeText={(number) => change({ number })}
                  error={rowErrors(errors, values, 'phones', row).number}
                  placeholder="(00) 00000-0000"
                />
              </TypedRow>
              <TextField
                label="Operadora"
                value={row.operator}
                onChangeText={(operator) => change({ operator })}
              />
            </>
          );
        }}
      </Repeatable>
      <DuplicateWarning duplicates={duplicates} by="phone" />

      <Repeatable
        title="E-mails"
        noun="e-mail"
        addLabel="Adicionar email"
        rows={emails}
        max={20}
        onAdd={() => set({ emails: [...emails, newEmail()] })}
        onRemove={(row) => set({ emails: emails.filter((other) => other !== row) })}
      >
        {(row) => {
          const change = (patch: Partial<typeof row>) =>
            set({ emails: emails.map((other) => (other === row ? { ...row, ...patch } : other)) });
          return (
            <TypedRow
              type={
                <SelectField
                  label="Tipo"
                  sheetTitle="Tipo de e-mail"
                  value={row.type}
                  onChange={(type) => type && change({ type })}
                  options={withCurrent(PLACE_TYPES, row.type)}
                />
              }
            >
              <TextField
                label="Email"
                required
                value={row.address}
                onChangeText={(address) => change({ address })}
                error={rowErrors(errors, values, 'emails', row).address}
                placeholder="email@exemplo.com.br"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </TypedRow>
          );
        }}
      </Repeatable>
      <DuplicateWarning duplicates={duplicates} by="email" />

      <Repeatable
        title="Sites"
        noun="site"
        addLabel="Adicionar site"
        rows={websites}
        max={10}
        onAdd={() => set({ websites: [...websites, newSite()] })}
        onRemove={(row) => set({ websites: websites.filter((other) => other !== row) })}
      >
        {(row) => (
          <TextField
            label="Site"
            required
            value={row.url}
            onChangeText={(url) =>
              set({ websites: websites.map((other) => (other === row ? { ...row, url } : other)) })
            }
            error={rowErrors(errors, values, 'websites', row).url}
            placeholder="www.exemplo.com.br"
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
          />
        )}
      </Repeatable>
    </>
  );
}
