import { useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Dropdown,
  EmptyState,
  Field,
  FormStack,
  Icon,
  IconButton,
  Modal,
  ModalActions,
  SearchBox,
  Skeleton,
  Textarea,
  TextInput,
  useConfirm,
  useToast,
} from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { api, ApiError, errorMessage } from '@/lib/api';
import { messageTemplatesKey } from '@/modules/messages/api';
import { keys, useQuickReplies, type QuickReply } from './api';
import { EmojiPicker } from './EmojiPicker';
import { fileProblem, formatText } from './format';
import { matchReplies } from './quickTrigger';
import { cleanShortcut, SHORTCUT_MAX } from './shortcut';

const BODY_MAX = 4000;
const SHORTCUT = /^[\p{L}\p{N}_.-]+$/u;
const VARIABLES = [
  { token: '{{cliente.nome}}', label: 'Nome do cliente', sample: 'Maria Souza' },
  { token: '{{processo.titulo}}', label: 'Título do processo', sample: 'Ação de cobrança' },
  { token: '{{processo.numero}}', label: 'Número do processo', sample: '0000000-00.0000.0.00.0000' },
  { token: '{{escritorio.nome}}', label: 'Nome do escritório', sample: 'Nome do escritório' },
  { token: '{{data.hoje}}', label: 'Data de hoje', sample: new Date().toLocaleDateString('pt-BR') },
];

/** Rascunho do formulário: uma nova (com o atalho digitado na conversa ou o texto de uma mensagem) ou uma existente. */
export interface ReplyDraft {
  reply?: QuickReply;
  shortcut?: string;
  body?: string;
}

/** Gerenciar respostas rápidas sem sair da conversa: busca, lista, criar, editar, duplicar e excluir. */
export function QuickRepliesPanel({ initial, onClose }: { initial: ReplyDraft | null; onClose: () => void }) {
  const [editing, setEditing] = useState<ReplyDraft | null>(initial);
  if (editing)
    return (
      <ReplyForm
        draft={editing}
        onDone={() => (initial ? onClose() : setEditing(null))}
        onClose={() => (initial ? onClose() : setEditing(null))}
      />
    );
  return <ReplyList onEdit={setEditing} onClose={onClose} />;
}

function ReplyList({ onEdit, onClose }: { onEdit: (draft: ReplyDraft) => void; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const replies = useQuickReplies();
  const [q, setQ] = useState('');
  const list = matchReplies(replies.data ?? [], q.trim().replace(/^\//, ''));
  const remove = useMutation({
    mutationFn: (r: QuickReply) => api.del(`/quick-replies/${r.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.quickReplies });
      void qc.invalidateQueries({ queryKey: messageTemplatesKey });
      toast.success('Resposta rápida excluída.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Modal
      open
      placement="drawer"
      size="narrow"
      onClose={onClose}
      title="Respostas rápidas"
      description="São do escritório inteiro. Na conversa, digite / para usar."
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <SearchBox
            value={q}
            onChange={setQ}
            onClear={() => setQ('')}
            inputLabel="Procurar resposta rápida"
            placeholder="Procurar"
            className="min-w-0 flex-1"
          />
          <Button icon={<Icon name="plus" />} onClick={() => onEdit({ shortcut: '' })}>
            Nova
          </Button>
        </div>
        {replies.isError && <ErrorCard error={replies.error} onRetry={() => replies.refetch()} />}
        {replies.isLoading && <Skeleton count={5} height={48} />}
        {replies.isSuccess && !list.length && (
          <EmptyState
            compact
            filtered={!!q.trim()}
            title={q.trim() ? 'Nenhuma resposta encontrada' : 'Nenhuma resposta rápida'}
            description={q.trim() ? undefined : 'Guarde os textos que o escritório mais repete.'}
          />
        )}
        <ul className="m-0 flex list-none flex-col p-0">
          {list.map((r) => {
            const name = r.shortcut ? `/${r.shortcut}` : r.name;
            return (
              <li key={r.id} className="flex items-center gap-2 border-b border-border py-2 last:border-b-0">
                <button
                  type="button"
                  disabled={!r.canEdit}
                  className="min-w-0 flex-1 text-left enabled:cursor-pointer"
                  onClick={() => onEdit({ reply: r })}
                >
                  <span className="block truncate text-sm font-semibold">{name}</span>
                  <span className="line-clamp-2 text-sm [overflow-wrap:anywhere] text-muted-foreground">
                    {r.body || r.attachment?.name}
                  </span>
                </button>
                {r.attachment && <Icon name="paperclip" size="sm" aria-label="Com anexo" />}
                <Dropdown
                  align="end"
                  trigger={(p) => (
                    <IconButton {...p} label={`Opções de ${name}`} variant="ghost" size="icon-sm">
                      <Icon name="ellipsis-v" />
                    </IconButton>
                  )}
                  items={[
                    {
                      label: 'Editar',
                      icon: <Icon name="edit" />,
                      hidden: !r.canEdit,
                      onClick: () => onEdit({ reply: r }),
                    },
                    {
                      label: 'Duplicar',
                      icon: <Icon name="clone" />,
                      onClick: () =>
                        onEdit({
                          shortcut: cleanShortcut(`${(r.shortcut ?? r.name).slice(0, SHORTCUT_MAX - 2)}-2`),
                          body: r.body,
                        }),
                    },
                    {
                      label: 'Excluir',
                      icon: <Icon name="trash-alt" />,
                      danger: true,
                      hidden: !r.canEdit,
                      onClick: async () => {
                        if (
                          await confirm({
                            title: 'Excluir resposta rápida',
                            message: `Excluir ${name}? Ela sai para todo o escritório. As mensagens já enviadas continuam.`,
                            confirmLabel: 'Excluir',
                            danger: true,
                          })
                        )
                          remove.mutate(r);
                      },
                    },
                  ]}
                />
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}

function ReplyForm({
  draft,
  onDone,
  onClose,
}: {
  draft: ReplyDraft;
  onDone: () => void;
  onClose: () => void;
}) {
  const reply = draft.reply;
  const qc = useQueryClient();
  const toast = useToast();
  const [shortcut, setShortcut] = useState(
    reply ? (reply.shortcut ?? cleanShortcut(reply.name)) : cleanShortcut(draft.shortcut ?? ''),
  );
  const [body, setBody] = useState(reply?.body ?? draft.body ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [removed, setRemoved] = useState(false);
  const [emoji, setEmoji] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const emojiButton = useRef<HTMLSpanElement>(null);
  const kept = !file && !removed ? reply?.attachment : null;
  const preview = useMemo(
    () => VARIABLES.reduce((text, v) => text.split(v.token).join(v.sample), body.trim()),
    [body],
  );

  const insert = (text: string) => {
    const start = area.current?.selectionStart ?? body.length;
    const end = area.current?.selectionEnd ?? start;
    setBody((body.slice(0, start) + text + body.slice(end)).slice(0, BODY_MAX));
    requestAnimationFrame(() => {
      area.current?.focus({ preventScroll: true });
      area.current?.setSelectionRange(start + text.length, start + text.length);
    });
  };

  const save = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('shortcut', shortcut);
      form.append('body', body.trim());
      if (removed && !file) form.append('removeAttachment', '1');
      if (file) form.append('file', file, file.name);
      return api.upload<QuickReply>(reply ? `/quick-replies/${reply.id}` : '/quick-replies', form);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.quickReplies });
      void qc.invalidateQueries({ queryKey: messageTemplatesKey });
      toast.success(`Resposta rápida /${shortcut} salva.`);
      onDone();
    },
    onError: (e) => {
      const fields = e instanceof ApiError ? e.fieldErrors : {};
      setErrors(fields);
      if (!Object.keys(fields).length) toast.error(errorMessage(e));
    },
  });

  const submit = () => {
    if (save.isPending) return;
    const next: Record<string, string> = {};
    if (!shortcut) next.shortcut = 'Obrigatório';
    else if (!SHORTCUT.test(shortcut)) next.shortcut = 'Use letras, números, hífen, ponto ou sublinhado.';
    if (!body.trim() && !file && !kept) next.body = 'Escreva a mensagem ou anexe um arquivo.';
    setErrors(next);
    if (!Object.keys(next).length) save.mutate();
  };

  return (
    <Modal
      open
      placement="drawer"
      size="narrow"
      onClose={onClose}
      title={reply ? 'Editar resposta rápida' : 'Nova resposta rápida'}
      footer={
        <ModalActions
          onCancel={onClose}
          cancelDisabled={save.isPending}
          confirmLabel="Salvar"
          onConfirm={submit}
          loading={save.isPending}
        />
      }
    >
      <FormStack>
        <Field
          label="Atalho"
          required
          htmlFor="qr-shortcut"
          error={errors.shortcut}
          hint="Sem espaço. Cada atalho é único no escritório."
          counter={{ value: shortcut.length, max: SHORTCUT_MAX }}
        >
          <div className="flex items-center gap-2">
            <span aria-hidden className="text-muted-foreground">
              /
            </span>
            <TextInput
              id="qr-shortcut"
              value={shortcut}
              autoComplete="off"
              placeholder="boasvindas"
              invalid={!!errors.shortcut}
              onChange={(e) => setShortcut(cleanShortcut(e.target.value))}
            />
          </div>
        </Field>
        <Field
          label="Mensagem"
          required
          htmlFor="qr-body"
          error={errors.body}
          counter={{ value: body.length, max: BODY_MAX }}
        >
          <Textarea
            ref={area}
            id="qr-body"
            rows={7}
            value={body}
            maxLength={BODY_MAX}
            invalid={!!errors.body}
            onChange={(e) => setBody(e.target.value)}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <span ref={emojiButton} className="inline-flex">
            <Button
              size="sm"
              variant="outline"
              icon={<Icon name="smile" />}
              aria-expanded={emoji}
              onClick={() => setEmoji((v) => !v)}
            >
              Emoji
            </Button>
          </span>
          <Dropdown
            trigger={(p) => (
              <Button {...p} size="sm" variant="outline" icon={<Icon name="brackets-curly" />}>
                Dados do cliente
              </Button>
            )}
            items={VARIABLES.map((v) => ({ label: v.label, onClick: () => insert(v.token) }))}
          />
          <Button
            size="sm"
            variant="outline"
            icon={<Icon name="paperclip" />}
            onClick={() => picker.current?.click()}
          >
            {file || kept ? 'Trocar anexo' : 'Anexar arquivo'}
          </Button>
          <input
            ref={picker}
            type="file"
            hidden
            aria-label="Anexo da resposta rápida"
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              e.target.value = '';
              if (!chosen) return;
              const problem = fileProblem(chosen);
              if (problem) toast.error(problem);
              else setFile(chosen);
            }}
          />
        </div>
        {(file || kept) && (
          <p className="m-0 flex items-center gap-2 text-sm">
            <Icon name="paperclip" size="sm" aria-hidden />
            <span className="min-w-0 truncate">{file?.name ?? kept?.name}</span>
            <IconButton
              label="Tirar o anexo"
              variant="ghost"
              size="icon-xs"
              onClick={() => (file ? setFile(null) : setRemoved(true))}
            >
              <Icon name="times" />
            </IconButton>
          </p>
        )}
        {preview && (
          <section aria-label="Prévia">
            <p className="m-0 mb-1.5 text-sm text-muted-foreground">Prévia, com dados de exemplo</p>
            <div className="ml-auto w-fit max-w-[90%] rounded-2xl bg-muted px-3.5 py-2.5 text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">
              {formatText(preview).map((part, n) =>
                part.style === 'bold' ? (
                  <strong key={n}>{part.text}</strong>
                ) : part.style === 'italic' ? (
                  <em key={n}>{part.text}</em>
                ) : part.style === 'strike' ? (
                  <s key={n}>{part.text}</s>
                ) : (
                  part.text
                ),
              )}
            </div>
          </section>
        )}
      </FormStack>
      <EmojiPicker anchor={emojiButton} open={emoji} onClose={() => setEmoji(false)} onPick={insert} />
    </Modal>
  );
}
