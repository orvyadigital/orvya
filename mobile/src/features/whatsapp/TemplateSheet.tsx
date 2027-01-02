import { fold } from '@orvya/shared/whatsapp';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { SearchField, TextArea, TextField } from '@/components/Field';
import { OptionRow, SelectField } from '@/components/Select';
import { Sheet } from '@/components/Sheet';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api, ApiError } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { confirmDiscard } from '@/lib/dialogs';
import { errorMessage } from '@/lib/errors';
import { colors, space } from '@/theme';
import { keys, useMetaTemplates } from './api';
import { FormattedText } from './FormattedText';
import { send } from './outbox';
import { fieldLabel, fillTemplate, firstValues, templateVariables } from './templates';
import type { ConversationDetail, MetaTemplate } from './types';

type Category = 'UTILITY' | 'MARKETING';
const CATEGORIES: { value: Category; label: string; description: string }[] = [
  {
    value: 'UTILITY',
    label: 'Aviso de serviço',
    description: 'Sobre algo que o cliente já tem com o escritório.',
  },
  {
    value: 'MARKETING',
    label: 'Divulgação',
    description: 'Convites e novidades. Siga as regras de publicidade da OAB.',
  },
];

/**
 * Modelos aprovados pela Meta. Escolher abre a conferência, com os campos e a prévia, na mesma folha: o envio é cobrado e não
 * tem volta.
 */
export function TemplateSheet({
  open,
  conversation,
  onClose,
}: {
  open: boolean;
  conversation: ConversationDetail;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const perms = usePerms();
  const admin = perms.can('admin.access') && !perms.readOnly;
  const templates = useMetaTemplates(conversation.connectionId, open);
  const [term, setTerm] = useState('');
  const [chosen, setChosen] = useState<MetaTemplate | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [creating, setCreating] = useState(false);

  const usable = (templates.data?.items ?? []).filter(({ sendable }) => sendable);
  const wanted = fold(term.trim());
  const items = wanted
    ? usable.filter(({ title, body }) => fold(`${title} ${body}`).includes(wanted))
    : usable;
  const clean = () => {
    setTerm('');
    setChosen(null);
    setCreating(false);
  };

  if (chosen) {
    const first = firstValues(chosen, conversation.name);
    const filled = chosen.variables.some((name) => values[name] !== first[name]);
    const leave = async (go: () => void) => {
      if (filled && !(await confirmDiscard())) return;
      go();
    };
    return (
      <Sheet
        open={open}
        onClose={() => void leave(onClose)}
        onClosed={clean}
        tall
        title={chosen.title}
        description="Cada envio de modelo é cobrado pela Meta no cartão do escritório."
        footer={
          <>
            <Button
              title="Voltar"
              size="lg"
              variant="neutral"
              style={styles.fill}
              onPress={() => void leave(() => setChosen(null))}
            />
            <Button
              title="Enviar"
              size="lg"
              style={styles.fill}
              disabled={!chosen.variables.every((name) => values[name]?.trim())}
              onPress={() => {
                void send(client, conversation.id, {
                  kind: 'template',
                  body: fillTemplate(chosen.body, values),
                  templateId: chosen.id,
                  values,
                });
                onClose();
              }}
            />
          </>
        }
      >
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
          {chosen.variables.map((name) => (
            <TextField
              key={name}
              label={fieldLabel(name)}
              required
              value={values[name] ?? ''}
              maxLength={1000}
              onChangeText={(text) => setValues({ ...values, [name]: text })}
            />
          ))}
          <Preview template={chosen} values={values} />
        </ScrollView>
      </Sheet>
    );
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      onClosed={clean}
      tall
      title="Enviar modelo"
      footer={
        admin && (
          <Button
            title="Criar modelo"
            icon="plus"
            variant="neutral"
            size="lg"
            style={styles.fill}
            onPress={() => setCreating(true)}
          />
        )
      }
    >
      <SearchField value={term} onSearch={setTerm} label="Pesquisar modelo" style={styles.search} />
      <FlatList
        data={items}
        keyExtractor={({ id }) => id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={({ item, index }) => (
          <OptionRow
            last={index === items.length - 1}
            label={item.title}
            description={item.body}
            onPress={() => {
              setValues(firstValues(item, conversation.name));
              setChosen(item);
            }}
          />
        )}
        ListEmptyComponent={
          templates.isPending ? (
            <ActivityIndicator color={colors.muted} style={styles.message} />
          ) : (
            <View style={styles.message}>
              <Text tone="muted" align="center">
                {templates.error
                  ? errorMessage(templates.error)
                  : wanted
                    ? `Nenhum modelo com “${term.trim()}”.`
                    : admin
                      ? 'Nenhum modelo aprovado. Crie um: a análise da Meta pode levar até 24 horas.'
                      : 'Nenhum modelo aprovado. Peça a um administrador para criar um.'}
              </Text>
              {templates.error && (
                <Button
                  title="Tentar de novo"
                  variant="neutral"
                  hug
                  onPress={() => void templates.refetch()}
                />
              )}
            </View>
          )
        }
      />
      <NewTemplate
        open={creating}
        connectionId={conversation.connectionId}
        onClose={() => setCreating(false)}
      />
    </Sheet>
  );
}

/** Como o cliente vai receber. */
function Preview({
  template,
  values,
}: {
  template: Pick<MetaTemplate, 'header' | 'body' | 'footer' | 'buttons'>;
  values: Record<string, string>;
}) {
  return (
    <View accessibilityLabel="Prévia" style={styles.preview}>
      {!!template.header && <Text variant="heading">{template.header}</Text>}
      <FormattedText text={fillTemplate(template.body, values)} />
      {!!template.footer && (
        <Text variant="small" tone="muted">
          {template.footer}
        </Text>
      )}
      {template.buttons.map((button) => (
        <Text key={button} tone="primary" align="center">
          {button}
        </Text>
      ))}
    </View>
  );
}

/** Criação de modelo só de texto. A Meta analisa cada um antes de liberar o envio. */
function NewTemplate({
  open,
  connectionId,
  onClose,
}: {
  open: boolean;
  connectionId: string;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Category>('UTILITY');
  const [body, setBody] = useState('');
  const [footer, setFooter] = useState('');
  const [examples, setExamples] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const variables = templateVariables(body);
  const save = useMutation({
    mutationFn: () =>
      api.post(`/whatsapp/connections/${connectionId}/templates`, {
        title: title.trim(),
        category,
        body: body.trim(),
        footer: footer.trim() || null,
        examples: Object.fromEntries(variables.map((name) => [name, examples[name]?.trim() ?? ''])),
      }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: keys.templates(connectionId) });
      toast.success('Modelo enviado para a análise da Meta.');
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError) setErrors(error.fieldErrors);
      toast.error(error);
    },
  });
  const submit = () => {
    const next: Record<string, string> = {};
    if (title.trim().length < 3) next.title = 'Use pelo menos 3 letras.';
    if (!body.trim()) next.body = 'Obrigatório';
    for (const name of variables) if (!examples[name]?.trim()) next[`examples.${name}`] = 'Dê um exemplo';
    setErrors(next);
    if (!Object.keys(next).length) save.mutate();
  };
  const dismiss = async () => {
    if ([title, body, footer].some((text) => text.trim()) && !(await confirmDiscard())) return;
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={() => void dismiss()}
      onClosed={() => {
        setTitle('');
        setBody('');
        setFooter('');
        setExamples({});
        setErrors({});
      }}
      locked={save.isPending}
      tall
      title="Criar modelo"
      description="A Meta analisa o texto antes de liberar o envio. Cada envio de modelo é cobrado pela Meta no cartão do escritório."
      footer={
        <Button
          title="Enviar para análise"
          size="lg"
          style={styles.fill}
          loading={save.isPending}
          onPress={submit}
        />
      }
    >
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
        <TextField
          label="Nome"
          required
          value={title}
          maxLength={60}
          placeholder="Lembrete de audiência"
          error={errors.title}
          onChangeText={setTitle}
        />
        <SelectField
          label="Tipo"
          required
          value={category}
          onChange={(value) => value && setCategory(value)}
          options={CATEGORIES}
        />
        <TextArea
          label="Mensagem"
          required
          value={body}
          maxLength={1024}
          error={errors.body}
          hint="Para um dado que muda a cada envio, escreva o nome dele entre chaves, como {{nome}} ou {{data}}."
          onChangeText={setBody}
        />
        {variables.map((name) => (
          <TextField
            key={name}
            label={`Exemplo de ${name.replace(/_/g, ' ')}`}
            required
            value={examples[name] ?? ''}
            maxLength={200}
            error={errors[`examples.${name}`]}
            onChangeText={(text) => setExamples({ ...examples, [name]: text })}
          />
        ))}
        <TextField
          label="Rodapé"
          value={footer}
          maxLength={60}
          error={errors.footer}
          onChangeText={setFooter}
        />
        {!!body.trim() && (
          <Preview
            template={{ header: null, body, footer: footer.trim() || null, buttons: [] }}
            values={examples}
          />
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  search: { marginHorizontal: space.lg, marginBottom: space.sm },
  fields: { gap: space.lg, paddingHorizontal: space.lg, paddingBottom: space.lg },
  message: { padding: space.xl, gap: space.md, alignItems: 'center' },
  preview: {
    alignSelf: 'flex-end',
    maxWidth: '90%',
    gap: space.xs,
    padding: space.md,
    borderRadius: 17,
    borderCurve: 'continuous',
    backgroundColor: colors.primary100,
  },
});
