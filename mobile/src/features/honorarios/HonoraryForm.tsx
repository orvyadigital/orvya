import { useToday } from '@/components/Calendar';
import { Button } from '@/components/Button';
import { DateField } from '@/components/DateFields';
import { Checkbox, MoneyField, TextArea, TextField } from '@/components/Field';
import { FieldPair } from '@/components/FieldPair';
import { FormScreen } from '@/components/FormScreen';
import { Segmented } from '@/components/Tabs';
import { Text } from '@/components/Text';
import { api } from '@/lib/api';
import { LineCard } from './LineCard';
import { LinksFields } from './LinksFields';
import {
  honoraryBody,
  honoraryChanges,
  honoraryProblems,
  honoraryValuesOf,
  linkRequired,
  MAX_LINES,
  nextInstallment,
  problemLabels,
  type HonoraryLine,
  type HonoraryValues,
} from './rules';
import type { Honorary } from './types';
import { useFeeForm, useOpeningLinks, useSaveFee } from './useFeeForm';

/** Adicionar ou editar honorário: valor fixo, em uma ou mais parcelas, ou percentual sobre o êxito. */
export function HonoraryForm({ honorary, success = false }: { honorary?: Honorary; success?: boolean }) {
  const today = useToday();
  const links = useOpeningLinks();
  const save = useSaveFee(!honorary);
  const form = useFeeForm<HonoraryLine, HonoraryValues>(
    honorary
      ? honoraryValuesOf(honorary)
      : {
          ...links,
          success,
          items: [{ dueDate: today, value: null, description: '', recurringMonthly: false }],
          successPct: '',
          alertOnClose: false,
          description: '',
        },
  );
  const { values, errors, set, setLine, errorOf } = form;
  const saved = honorary && form.opened;
  const single = values.items.length === 1;

  const submit = () =>
    form.submit(
      () => honoraryProblems(values, saved),
      () =>
        save(
          () =>
            honorary
              ? api.put(`/honoraries/${honorary.id}`, honoraryChanges(form.opened, values))
              : api.post('/honoraries', honoraryBody(values)),
          'O honorário foi salvo.',
        ),
    );

  return (
    <FormScreen
      title={honorary ? 'Editar honorário' : 'Adicionar honorário'}
      onSubmit={submit}
      submitting={form.submitting}
      dirty={form.dirty}
      invalid={problemLabels(errors)}
    >
      {!honorary && (
        <Segmented
          accessibilityLabel="Tipo de honorário"
          value={values.success ? 'success' : 'fixed'}
          onChange={(next) => {
            set({ success: next === 'success' });
            form.setErrors({});
          }}
          items={[
            { value: 'fixed', label: 'Valor fixo' },
            { value: 'success', label: '% no êxito' },
          ]}
        />
      )}
      <LinksFields
        values={values}
        errors={errors}
        onChange={form.setLinks}
        linkRequired={linkRequired(saved)}
      />
      {values.success ? (
        <>
          <TextField
            label="% de honorário"
            required
            prefix="%"
            placeholder="Ex.: 20"
            keyboardType="decimal-pad"
            value={values.successPct}
            error={errors.successPct}
            onChangeText={(text) => set({ successPct: text.replace(/[^\d,.]/g, '') })}
          />
          <TextArea
            label="Descrição"
            required
            placeholder="Ex.: 20% do proveito econômico obtido"
            maxLength={1000}
            value={values.description}
            error={errors.description}
            onChangeText={(description) => set({ description })}
          />
          <Checkbox
            label="Alertar ao encerrar o processo"
            checked={values.alertOnClose}
            onChange={(alertOnClose) => set({ alertOnClose })}
          />
          {/* No cadastro ainda não há valor: ele vem na edição, quando o êxito é confirmado. */}
          {honorary && (
            <>
              <FieldPair>
                <MoneyField
                  label="Valor do honorário"
                  value={values.items[0].value}
                  error={errorOf(0, 'value')}
                  onChangeValue={(value) => setLine(0, { value })}
                />
                <DateField
                  label="Vencimento"
                  required={!!values.items[0].value}
                  clearable
                  value={values.items[0].dueDate}
                  error={errorOf(0, 'dueDate')}
                  onChange={(dueDate) => setLine(0, { dueDate })}
                />
              </FieldPair>
              <Text tone="muted">
                Informe o valor quando o êxito for confirmado: o honorário passa de “Aguardando êxito” para “A
                faturar” e pode entrar na fatura do cliente.
              </Text>
            </>
          )}
        </>
      ) : (
        <>
          {values.items.map((line, index) => (
            <LineCard
              key={index}
              title={`Parcela ${index + 1}`}
              single={single}
              onRemove={() => form.removeLine(index)}
            >
              <FieldPair>
                <DateField
                  label="Vencimento"
                  required
                  value={line.dueDate}
                  error={errorOf(index, 'dueDate')}
                  onChange={(dueDate) => setLine(index, { dueDate })}
                />
                <MoneyField
                  label="Valor"
                  required
                  value={line.value}
                  error={errorOf(index, 'value')}
                  onChangeValue={(value) => setLine(index, { value })}
                />
              </FieldPair>
              <TextField
                label="Descrição"
                required
                placeholder="Ex.: Honorários iniciais"
                maxLength={1000}
                value={line.description}
                error={errorOf(index, 'description')}
                onChangeText={(description) => setLine(index, { description })}
              />
              {!honorary && (
                <Checkbox
                  label="Repetir mensalmente"
                  description="Gera 12 parcelas mensais."
                  checked={line.recurringMonthly}
                  onChange={(recurringMonthly) => setLine(index, { recurringMonthly })}
                />
              )}
            </LineCard>
          ))}
          {!honorary && values.items.length < MAX_LINES && (
            <Button
              title="Adicionar outra parcela"
              icon="plus"
              variant="neutral"
              style={{ alignSelf: 'flex-start' }}
              onPress={() => set({ items: [...values.items, nextInstallment(values.items)] })}
            />
          )}
        </>
      )}
    </FormScreen>
  );
}
