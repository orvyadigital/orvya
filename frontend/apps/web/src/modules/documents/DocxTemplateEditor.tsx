import { useEditorGuard } from '@/lib/useEditorGuard';
import { useId, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Card,
  copyText,
  Field,
  FileDrop,
  FormRow,
  FormStack,
  Icon,
  Modal,
  Section,
  Spinner,
  TextInput,
  useToast,
  ModalActions,
} from '@orvya/ui';
import {
  DOCUMENT_VARIABLE_GROUPS,
  docxTemplateSchema,
  variableToken,
  type TemplateCustomVariable,
} from '@orvya/shared';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useFormErrors } from '@/lib/forms';
import type { DocumentTemplate } from './types';

export default function DocxTemplateEditor({
  template,
  onClose,
}: {
  template: DocumentTemplate | null;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const toastId = useId();

  const [title, setTitle] = useState(template?.title ?? '');
  const [fileName, setFileName] = useState(template?.fileName || template?.title || '');
  const saved = template?.customVariables ?? [];
  /** Arquivo novo já conferido e as variáveis próprias dele; sem ele, valem as do arquivo guardado no modelo. */
  const [upload, setUpload] = useState<{ file: File; custom: string[] } | null>(null);
  const file = upload?.file ?? null;
  /** Título de cada variável: trocar ou retirar o arquivo não apaga o que já foi digitado. */
  const [labels, setLabels] = useState(() => new Map(saved.map((v) => [v.name, v.label])));
  const variables: TemplateCustomVariable[] = (upload?.custom ?? saved.map((v) => v.name)).map((name) => ({
    name,
    label: labels.get(name) ?? '',
  }));
  const [inspecting, setInspecting] = useState(false);
  const [fileError, setFileError] = useState('');
  const inspection = useRef(0);
  const { errors, validate, apiError } = useFormErrors();
  /** Recusado o arquivo novo, um modelo já gravado segue com o dele, e o resto pode ser salvo. */
  const keepsCurrent = !!template?.storageKey && !file;
  const refuse = (reason: string) =>
    setFileError(
      template?.storageKey
        ? `${reason.replace(/\.?$/, '.')} O modelo continua com o arquivo atual.`
        : reason,
    );
  const choose = async (next: File | null) => {
    if (save.isPending) return;
    const ticket = ++inspection.current;
    setUpload(null);
    setFileError('');
    if (!next) {
      setInspecting(false);
      return;
    }
    if (!/\.docx$/i.test(next.name) || next.size > 10 * 1024 * 1024) {
      setInspecting(false);
      refuse('Selecione um arquivo .docx de até 10 MB.');
      return;
    }
    setInspecting(true);
    try {
      const body = new FormData();
      body.append('file', next);
      const result = await api.upload<{ custom: string[] }>('/document-templates/validate', body);
      if (ticket !== inspection.current) return;
      setUpload({ file: next, custom: result.custom });
      // O que a pessoa digitou durante a conferência continua.
      const name = next.name.replace(/\.docx$/i, '');
      setTitle((current) => current || name);
      setFileName((current) => current || name);
    } catch (e) {
      // O motivo vem no campo `file` (arquivo que não é .docx, variáveis demais…); "Revise os campos indicados" sozinho não diz qual é.
      if (ticket === inspection.current) {
        const reason = e instanceof ApiError ? e.fieldErrors.file : undefined;
        refuse(reason ?? errorMessage(e));
        if (reason) toast.error(reason);
        else apiError(e);
      }
    } finally {
      if (ticket === inspection.current) setInspecting(false);
    }
  };
  const save = useMutation({
    mutationFn: async () => {
      if (!file && !template?.storageKey) {
        setFileError('Selecione um arquivo .docx');
        return;
      }
      const input = validate(docxTemplateSchema, { title, fileName, customVariables: variables });
      if (!input) return;
      const body = new FormData();
      body.append('title', input.title);
      body.append('fileName', input.fileName);
      body.append('customVariables', JSON.stringify(input.customVariables));
      if (file) body.append('file', file);
      // O "processando" só abre depois da validação local.
      toast.loading('Salvando modelo…', { id: toastId });
      await api.upload(
        template ? `/document-templates/${template.id}/docx` : '/document-templates/docx',
        body,
      );
      return true;
    },
    onSuccess: (result) => {
      if (!result) return;
      qc.invalidateQueries({ queryKey: ['documents', 'templates'] });
      toast.success('Modelo salvo.', { id: toastId });
      editor.commit();
      onClose();
    },
    onError: (e) => {
      const fields = e instanceof ApiError && e.code === 'VALIDATION_ERROR' ? e.fieldErrors : {};
      if (fields.file) setFileError(fields.file);
      // Só o arquivo foi recusado: o aviso traz o motivo, e não apenas "Revise os campos indicados".
      if (fields.file && Object.keys(fields).length === 1) toast.error(fields.file, { id: toastId });
      else apiError(e, toastId);
    },
  });
  const editor = useEditorGuard({ title, fileName, variables, file }, save.isPending || inspecting);
  const close = () => editor.close(onClose);
  return (
    <Modal
      open
      size="full"
      title={template ? 'Editar modelo de documento' : 'Adicionar modelo de documento'}
      onClose={close}
      footer={
        <ModalActions
          onCancel={close}
          cancelDisabled={save.isPending}
          confirmLabel="Salvar"
          onConfirm={() => save.mutate()}
          loading={save.isPending}
          disabled={inspecting || (!!fileError && !keepsCurrent)}
        />
      }
    >
      <FormRow style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(240px, 1fr)', alignItems: 'start' }}>
        <FormStack>
          <Field label="Título do modelo" required htmlFor="tpl-title" error={errors.title}>
            <TextInput
              invalid={!!errors.title}
              id="tpl-title"
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field label="Nome do arquivo gerado" required htmlFor="tpl-filename" error={errors.fileName}>
            <TextInput
              invalid={!!errors.fileName}
              id="tpl-filename"
              value={fileName}
              maxLength={500}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="Ex.: Procuração - ${Nome_pessoa}"
            />
          </Field>
          <Field label="Arquivo Word (.docx)" required error={fileError || errors.file}>
            <FileDrop
              files={file ? [file] : []}
              onChange={(files) => {
                void choose(files[0] ?? null);
              }}
              multiple={false}
              accept=".docx"
              label="Arraste o arquivo Word (até 10 MB) aqui ou clique para selecionar"
            />
            {template?.sourceName && (
              <Button
                variant="link"
                onClick={() =>
                  void toast
                    .promise(api.download(`/document-templates/${template.id}/download`), {
                      loading: 'Baixando modelo…',
                      success: 'Modelo baixado.',
                    })
                    .catch(() => undefined)
                }
              >
                Baixar {template.sourceName}
              </Button>
            )}
            {inspecting && <Spinner label="Conferindo o arquivo…" />}
          </Field>
          {variables.length > 0 && (
            <Section title="Variáveis próprias">
              <FormStack>
                <p className="muted">Dê um título a cada variável.</p>
                {variables.map((v, i) => (
                  <Field
                    key={v.name}
                    label={variableToken(v.name)}
                    htmlFor={`tpl-custom-${i}`}
                    required
                    error={errors[`customVariables.${i}.label`] || errors.customVariables}
                  >
                    <TextInput
                      id={`tpl-custom-${i}`}
                      value={v.label}
                      maxLength={80}
                      onChange={(e) => setLabels((current) => new Map(current).set(v.name, e.target.value))}
                    />
                  </Field>
                ))}
              </FormStack>
            </Section>
          )}
        </FormStack>
        <aside aria-label="Variáveis disponíveis">
          <Card
            title="Variáveis disponíveis"
            icon={<Icon name="brackets-curly" />}
            compact
            className="overflow-y-auto"
          >
            <p className="muted">
              Clique para copiar. Para um campo próprio, escreva no Word, por exemplo, {'${Valor_acordado}'}.
            </p>
            {/* Um grupo aberto por vez, com as variáveis em fichas lado a lado (31/12/2026, pedido do dono). */}
            <div className="flex flex-col divide-y divide-border">
              {DOCUMENT_VARIABLE_GROUPS.map((g, i) => (
                <details key={g.title} name="variaveis" open={i === 0} className="group [interpolate-size:allow-keywords] [&::details-content]:h-0 [&::details-content]:overflow-hidden [&::details-content]:[transition:height_200ms_ease,content-visibility_200ms_allow-discrete] open:[&::details-content]:h-auto motion-reduce:[&::details-content]:transition-none">
                  <summary className="flex cursor-pointer list-none items-center gap-2 py-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                    <Icon name="angle-right" size="xs" aria-hidden className="transition-transform duration-200 group-open:rotate-90 motion-reduce:transition-none" />
                    <span className="min-w-0 flex-1">{g.title}</span>
                    <span className="text-xs font-normal text-muted-foreground">{g.variables.length}</span>
                  </summary>
                  <div className="flex flex-wrap gap-1 pb-3">
                    {g.variables.map((v) => (
                      <Button
                        key={v.name}
                        variant="outline"
                        size="xs"
                        title={v.hint || variableToken(v.name)}
                        className="h-auto! min-h-5! max-w-full rounded-full px-2! py-0! text-xs! leading-5! font-normal text-left whitespace-normal"
                        onClick={() => copyText(variableToken(v.name), toast, 'Variável copiada.')}
                      >
                        {v.label}
                      </Button>
                    ))}
                  </div>
                </details>
              ))}
            </div>
          </Card>
        </aside>
      </FormRow>
    </Modal>
  );
}
