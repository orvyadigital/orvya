import { SettingsActions } from '@/components/SettingsSection';
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  COLUMN_WIDTH,
  EmptyState,
  Field,
  FormStack,
  Icon,
  CircleIconButton,
  Modal,
  ModalActions,
  Table,
  Textarea,
  TextInput,
  useConfirm,
  useToast,
} from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useEditorGuard } from '@/lib/useEditorGuard';
import { cleanShortcut, replyMax, replyTooLong, SHORTCUT_MAX } from '@/modules/whatsapp/shortcut';
import { refreshTemplates, useMessageTemplates, type MessageTemplate } from './api';

const Attachment = ({ name }: { name: string }) => (
  <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
    <Icon name="paperclip" size="sm" aria-label="Anexo" />
    <span className="min-w-0 truncate">{name}</span>
  </span>
);

/** Configurações › Respostas rápidas: os textos que a barra (/) traz nas conversas do WhatsApp. */
export default function QuickRepliesTab() {
  const templates = useMessageTemplates();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [modal, setModal] = useState<MessageTemplate | 'new' | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => api.del(`/message-templates/${id}`),
    onMutate: () => toast.loading('Excluindo resposta rápida…'),
    onSuccess: (_r, _v, id) => {
      refreshTemplates(qc);
      toast.success('Resposta rápida excluída.', { id });
    },
    onError: (error, _v, id) => toast.error(errorMessage(error), { id }),
  });
  return (
    <>
      <SettingsActions>
        <Button icon={<Icon name="plus" />} onClick={() => setModal('new')}>
          Nova resposta rápida
        </Button>
      </SettingsActions>
      {templates.isError && !templates.data ? (
        <ErrorCard error={templates.error} onRetry={() => templates.refetch()} />
      ) : (
        <Table<MessageTemplate>
          caption="Respostas rápidas"
          rows={(templates.data ?? []).filter((t) => t.kind === 'QUICK')}
          loading={templates.isLoading}
          rowKey={(t) => t.id}
          onRowClick={setModal}
          columns={[
            {
              key: 'name',
              header: 'Nome',
              width: COLUMN_WIDTH.secondary,
              render: (t) => (
                <>
                  <span className="list-title">{t.name}</span>
                  {t.shortcut && t.shortcut !== t.name && (
                    <span className="block text-xs text-muted-foreground">/{t.shortcut}</span>
                  )}
                </>
              ),
            },
            {
              key: 'body',
              header: 'Texto',
              width: COLUMN_WIDTH.primary,
              render: (t) => (
                <>
                  {t.body && <span className="line-clamp-2 text-muted-foreground">{t.body}</span>}
                  {t.attachment && <Attachment name={t.attachment.name} />}
                </>
              ),
            },
          ]}
          actions={(t) => (
            <>
              <CircleIconButton label={`Editar ${t.name}`} onClick={() => setModal(t)}>
                <Icon name="edit" />
              </CircleIconButton>
              <CircleIconButton
                label={`Excluir ${t.name}`}
                disabled={remove.isPending}
                onClick={async () => {
                  if (
                    await confirm({
                      title: 'Excluir resposta rápida',
                      message: `Excluir “${t.name}”? As mensagens já enviadas continuam no histórico.`,
                      confirmLabel: 'Excluir',
                      danger: true,
                    })
                  )
                    remove.mutate(t.id);
                }}
              >
                <Icon name="trash-alt" />
              </CircleIconButton>
            </>
          )}
          empty={
            <EmptyState
              compact
              illustration="settings"
              title="Nenhuma resposta rápida"
              description="Crie textos como Boas-vindas ou Documentos pendentes."
            />
          }
        />
      )}
      {modal && (
        <QuickReplyModal template={modal === 'new' ? undefined : modal} onClose={() => setModal(null)} />
      )}
    </>
  );
}

function QuickReplyModal({ template, onClose }: { template?: MessageTemplate; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [name, setName] = useState(template?.name ?? '');
  const [shortcut, setShortcut] = useState(template?.shortcut ?? '');
  const [body, setBody] = useState(template?.body ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const attachment = template?.attachment;
  const bodyMax = replyMax(!!attachment);
  const save = useMutation({
    mutationFn: () => {
      const payload = { kind: 'QUICK', name, subject: null, body, shortcut: shortcut || null };
      return template
        ? api.put<MessageTemplate>(`/message-templates/${template.id}`, payload)
        : api.post<MessageTemplate>('/message-templates', payload);
    },
    onMutate: () => toast.loading('Salvando resposta rápida…'),
    onSuccess: (_r, _v, id) => {
      refreshTemplates(qc);
      toast.success('Resposta rápida salva.', { id });
      editor.commit();
      onClose();
    },
    onError: (e, _v, id) => {
      if (e instanceof ApiError) setErrors(e.fieldErrors);
      toast.error(errorMessage(e), { id });
    },
  });
  const editor = useEditorGuard({ name, shortcut, body }, save.isPending);
  const requestClose = () => editor.close(onClose);
  const submit = () => {
    if (save.isPending) return;
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Obrigatório';
    const tooLong = replyTooLong(body, !!attachment);
    if (!body.trim() && !attachment) next.body = 'Obrigatório';
    else if (tooLong) next.body = tooLong;
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate();
  };
  return (
    <Modal
      open
      onClose={requestClose}
      title={template ? 'Editar resposta rápida' : 'Nova resposta rápida'}
      footer={
        <ModalActions
          onCancel={requestClose}
          cancelDisabled={save.isPending}
          confirmLabel="Salvar"
          onConfirm={submit}
          loading={save.isPending}
        />
      }
    >
      <FormStack>
        <Field label="Nome" required htmlFor="mt-name" error={errors.name}>
          <TextInput
            id="mt-name"
            value={name}
            maxLength={80}
            invalid={!!errors.name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field
          label="Atalho no WhatsApp"
          htmlFor="mt-shortcut"
          error={errors.shortcut}
          hint="Nas conversas da Caixa de entrada, digite / e o atalho."
        >
          <TextInput
            id="mt-shortcut"
            value={shortcut}
            maxLength={SHORTCUT_MAX}
            autoComplete="off"
            invalid={!!errors.shortcut}
            onChange={(e) => setShortcut(cleanShortcut(e.target.value))}
          />
        </Field>
        <Field
          label="Texto"
          required={!attachment}
          htmlFor="mt-body"
          error={errors.body}
          counter={{ value: body.length, max: bodyMax }}
          hint="Variáveis: {{cliente.nome}}, {{processo.titulo}}, {{processo.numero}}, {{escritorio.nome}}, {{data.hoje}}."
        >
          <Textarea
            id="mt-body"
            value={body}
            rows={8}
            maxLength={bodyMax}
            invalid={!!errors.body}
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>
        {attachment && <Attachment name={attachment.name} />}
      </FormStack>
    </Modal>
  );
}
