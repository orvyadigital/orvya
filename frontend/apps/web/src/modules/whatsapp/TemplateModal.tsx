import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Field,
  FormStack,
  Modal,
  ModalActions,
  RadioGroup,
  Textarea,
  TextInput,
  useToast,
} from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useEditorGuard } from '@/lib/useEditorGuard';
import { keys, type Conversation, type MetaTemplate } from './api';
import { send } from './outbox';

export const TEMPLATE_STATUS: Record<
  MetaTemplate['status'],
  { label: string; tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral' }
> = {
  APPROVED: { label: 'Aprovado', tone: 'success' },
  PENDING: { label: 'Em análise', tone: 'info' },
  REJECTED: { label: 'Recusado', tone: 'danger' },
  PAUSED: { label: 'Pausado pela Meta', tone: 'warning' },
  DISABLED: { label: 'Desativado pela Meta', tone: 'neutral' },
};

/** Categoria como a pessoa a entende: a Meta cobra as duas de forma diferente. */
export const CATEGORY_LABEL: Record<string, string> = {
  UTILITY: 'Aviso de serviço',
  MARKETING: 'Divulgação',
  AUTHENTICATION: 'Código de acesso',
};

const VARIABLE = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;
export const templateVariables = (body: string) => [
  ...new Set([...body.matchAll(VARIABLE)].map((m) => m[1])),
];
export const fillTemplate = (body: string, values: Record<string, string>) =>
  body.replace(VARIABLE, (token, name: string) => values[name]?.trim() || token);

/** Campos sem acento no modelo, porque a Meta só aceita letras simples no nome deles. */
const FIELD_LABEL: Record<string, string> = { horario: 'Horário', titulo: 'Título' };
const fieldLabel = (name: string) => {
  if (/^\d+$/.test(name)) return `Campo ${name}`;
  const text = name.replace(/_/g, ' ');
  return FIELD_LABEL[name] ?? text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
};

/** Conferência do modelo escolhido na lista: os campos, a prévia e o envio. */
export function TemplateModal({
  conversation,
  template,
  title = template.title,
  description,
  initial,
  onBack,
  onSent,
}: {
  conversation: Pick<Conversation, 'id' | 'name'>;
  template: MetaTemplate;
  title?: string;
  description?: string;
  /** Campos já preenchidos por quem escolheu o modelo. */
  initial?: Record<string, string>;
  onBack: () => void;
  onSent: () => void;
}) {
  const qc = useQueryClient();
  // O nome do cliente é o campo mais comum: já vem preenchido quando o modelo o pede pelo nome.
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      template.variables.map((v) => [
        v,
        initial?.[v] ?? (/^(nome|cliente|nome_cliente)$/i.test(v) ? conversation.name : ''),
      ]),
    ),
  );
  return (
    <Modal
      open
      className="wa-dialog"
      onClose={onBack}
      title={title}
      description={description}
      footer={
        <ModalActions
          cancelLabel="Voltar"
          onCancel={onBack}
          confirmLabel="Enviar"
          disabled={!template.variables.every((v) => values[v]?.trim())}
          onConfirm={() => {
            void send(qc, conversation.id, {
              kind: 'template',
              body: fillTemplate(template.body, values),
              templateId: template.id,
              values,
            });
            onSent();
          }}
        />
      }
    >
      <FormStack>
        {template.variables.map((name) => (
          <Field key={name} label={fieldLabel(name)} required htmlFor={`tpl-${name}`}>
            <TextInput
              id={`tpl-${name}`}
              value={values[name] ?? ''}
              maxLength={1000}
              onChange={(e) => setValues({ ...values, [name]: e.target.value })}
            />
          </Field>
        ))}
        <TemplatePreview template={template} values={values} />
      </FormStack>
    </Modal>
  );
}

export function TemplatePreview({
  template,
  values = {},
}: {
  template: Pick<MetaTemplate, 'header' | 'body' | 'footer' | 'buttons'>;
  values?: Record<string, string>;
}) {
  return (
    <div className="ml-auto flex w-fit max-w-[90%] flex-col gap-1.5 rounded-2xl bg-muted px-3.5 py-2.5 text-sm [overflow-wrap:anywhere]">
      {template.header && <strong>{template.header}</strong>}
      <p className="m-0 whitespace-pre-wrap">{fillTemplate(template.body, values)}</p>
      {template.footer && <span className="text-xs text-muted-foreground">{template.footer}</span>}
      {template.buttons.map((b) => (
        <span key={b} className="border-t border-border pt-1.5 text-center text-primary-text">
          {b}
        </span>
      ))}
    </div>
  );
}

/** Criação de modelo só de texto. A Meta analisa cada um antes de liberar o envio. */
export function NewTemplateModal({ connectionId, onClose }: { connectionId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<'UTILITY' | 'MARKETING'>('UTILITY');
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
        examples: Object.fromEntries(variables.map((v) => [v, examples[v]?.trim() ?? ''])),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.templates(connectionId) });
      toast.success('Modelo enviado para a análise da Meta.');
      editor.commit();
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError) setErrors(e.fieldErrors);
      toast.error(errorMessage(e));
    },
  });
  const editor = useEditorGuard({ title, category, body, footer, examples }, save.isPending);
  const requestClose = () => editor.close(onClose);
  const submit = () => {
    if (save.isPending) return;
    const next: Record<string, string> = {};
    if (title.trim().length < 3) next.title = 'Use pelo menos 3 letras.';
    if (!body.trim()) next.body = 'Obrigatório';
    for (const v of variables) if (!examples[v]?.trim()) next[`examples.${v}`] = 'Dê um exemplo';
    setErrors(next);
    if (!Object.keys(next).length) save.mutate();
  };
  return (
    <Modal
      open
      className="wa-dialog"
      onClose={requestClose}
      title="Criar modelo"
      description="A Meta analisa o texto antes de liberar o envio. Cada envio de modelo é cobrado pela Meta no cartão do escritório."
      footer={
        <ModalActions
          onCancel={requestClose}
          cancelDisabled={save.isPending}
          confirmLabel="Enviar para análise"
          onConfirm={submit}
          loading={save.isPending}
        />
      }
    >
      <FormStack>
        <Field label="Nome" required htmlFor="nt-title" error={errors.title}>
          <TextInput
            id="nt-title"
            value={title}
            maxLength={60}
            placeholder="Lembrete de audiência"
            invalid={!!errors.title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </Field>
        <Field label="Tipo" required>
          <RadioGroup<'UTILITY' | 'MARKETING'>
            variant="cards"
            value={category}
            onChange={setCategory}
            options={[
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
            ]}
          />
        </Field>
        <Field
          label="Mensagem"
          required
          htmlFor="nt-body"
          error={errors.body}
          counter={{ value: body.length, max: 1024 }}
          hint="Para um dado que muda a cada envio, escreva o nome dele entre chaves, como {{nome}} ou {{data}}."
        >
          <Textarea
            id="nt-body"
            rows={6}
            maxLength={1024}
            value={body}
            invalid={!!errors.body}
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>
        {variables.map((v) => (
          <Field
            key={v}
            label={`Exemplo de ${v.replace(/_/g, ' ')}`}
            required
            htmlFor={`nt-${v}`}
            error={errors[`examples.${v}`]}
          >
            <TextInput
              id={`nt-${v}`}
              value={examples[v] ?? ''}
              maxLength={200}
              invalid={!!errors[`examples.${v}`]}
              onChange={(e) => setExamples({ ...examples, [v]: e.target.value })}
            />
          </Field>
        ))}
        <Field label="Rodapé" htmlFor="nt-footer" error={errors.footer}>
          <TextInput
            id="nt-footer"
            value={footer}
            maxLength={60}
            onChange={(e) => setFooter(e.target.value)}
          />
        </Field>
        {body.trim() && (
          <TemplatePreview
            template={{ header: null, body, footer: footer || null, buttons: [] }}
            values={examples}
          />
        )}
      </FormStack>
    </Modal>
  );
}

export function TemplateBadge({ status }: { status: MetaTemplate['status'] }) {
  const s = TEMPLATE_STATUS[status];
  return (
    <Badge status tone={s.tone}>
      {s.label}
    </Badge>
  );
}
