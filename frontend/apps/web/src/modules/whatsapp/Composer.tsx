import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Dropdown, Icon, IconButton, Tooltip, useToast } from '@orvya/ui';
import { Spinner } from '@orvya/ui/shadcn/spinner';
import {
  PromptInput,
  PromptInputAttachment,
  PromptInputAttachments,
  PromptInputBody,
  PromptInputButton,
  PromptInputHeader,
  PromptInputProvider,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  usePromptInputController,
  type PromptInputButtonProps,
  type PromptInputFile,
  type PromptInputMessage,
} from '@/components/ai-elements/prompt-input';
import { api, errorMessage } from '@/lib/api';
import { useQuickReplies, type ConversationDetail, type Message, type QuickReply } from './api';
import { AudioPlayer } from './AudioPlayer';
import { getDraft, setDraft } from './drafts';
import { EmojiPicker } from './EmojiPicker';
import { duration, fileProblem, missingVariables, variableLabel } from './format';
import { LIST_FOOT, LIST_OPTIONS, LIST_PANEL, optionClass } from './listPanel';
import { send } from './outbox';
import { Quote, quoteOf } from './Quote';
import { findSlash, matchReplies, type Slash } from './quickTrigger';
import { MAX_SECONDS, useRecorder } from './useRecorder';

const MAX_FILES = 10;
const MAX_TEXT = 4096;
/** Texto que acompanha foto, vídeo ou documento: a Meta aceita menos que numa mensagem comum. */
const MAX_CAPTION = 1024;

export interface ComposerProps {
  conversation: ConversationDetail;
  replyTo: Message | null;
  onReplyDone: () => void;
  /** Botão Sugerir resposta: só com o Orvya IA ligado neste número. */
  canSuggest: boolean;
  onTemplate: () => void;
  onManageReplies: (open: { create?: string; edit?: QuickReply } | null) => void;
}

/** Caixa da conversa, no layout do WhatsApp Web: o + (arquivo, resposta rápida e modelo), emoji, texto e voz ou enviar. */
export function Composer(props: ComposerProps) {
  const toast = useToast();
  const filter = (incoming: File[], current: PromptInputFile[]) => {
    const accepted = incoming.filter((file) => {
      const problem = fileProblem(file);
      if (problem) toast.error(problem);
      return !problem;
    });
    const room = Math.max(0, MAX_FILES - current.length);
    if (accepted.length > room) toast.warning(`Envie até ${MAX_FILES} arquivos por vez.`);
    return accepted.slice(0, room);
  };
  return (
    <PromptInputProvider
      key={props.conversation.id}
      initialInput={getDraft(props.conversation.id)}
      filterFiles={filter}
    >
      <Box {...props} />
    </PromptInputProvider>
  );
}

/** Botão da caixa com a dica padrão do app: o do ai-elements só tem a do navegador. */
function ToolButton({ label, ...props }: PromptInputButtonProps & { label: string }) {
  return (
    <Tooltip content={label}>
      <PromptInputButton aria-label={label} {...props} />
    </Tooltip>
  );
}

function Box({ conversation, replyTo, onReplyDone, canSuggest, onTemplate, onManageReplies }: ComposerProps) {
  const id = conversation.id;
  const qc = useQueryClient();
  const toast = useToast();
  const { textInput, attachments } = usePromptInputController();
  const text = textInput.value;
  const files = attachments.files;
  const input = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const emojiButton = useRef<HTMLSpanElement>(null);
  /** Lista fechada com Escape: não reabre enquanto a mesma "/" continuar no texto. */
  const dismissed = useRef<number | null>(null);
  const [slash, setSlash] = useState<Slash | null>(null);
  const [active, setActive] = useState(0);
  const [emoji, setEmoji] = useState(false);
  /** Resposta rápida com anexo escolhida: o arquivo sai do cadastro, com o texto da caixa junto. */
  const [withFile, setWithFile] = useState<QuickReply | null>(null);
  const [dragging, setDragging] = useState(false);
  const recorder = useRecorder((message) => toast.error(message));
  const replies = useQuickReplies();
  const listId = useId();
  const optionId = (n: number) => `${listId}-o${n}`;

  const options = slash ? matchReplies(replies.data ?? [], slash.query) : [];
  const activeIndex = Math.min(active, Math.max(0, options.length - 1));
  const missing = missingVariables(text);
  const limit = files.length || withFile ? MAX_CAPTION : MAX_TEXT;
  const tooLong = text.trim().length > limit;

  useEffect(() => setDraft(id, text), [id, text]);

  useEffect(() => {
    if (replyTo) input.current?.focus({ preventScroll: true });
  }, [replyTo]);

  // A altura acompanha o texto até o limite do CSS, depois rola (nem todo navegador conhece `field-sizing`).
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text, recorder.state]);

  useEffect(() => {
    if (slash) document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, slash]);

  const focusAt = (start: number, end = start) =>
    requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true });
      input.current?.setSelectionRange(start, end);
    });

  const replaceRange = (start: number, end: number, insert: string) => {
    const next = text.slice(0, start) + insert + text.slice(end);
    textInput.setInput(next);
    return next;
  };

  const insertAtCaret = (insert: string) => {
    const el = input.current;
    const start = el?.selectionStart ?? text.length;
    replaceRange(start, el?.selectionEnd ?? start, insert);
    focusAt(start + insert.length);
  };

  const detect = (value: string, caret: number) => {
    const found = findSlash(value, caret);
    if (!found) dismissed.current = null;
    if (!found || dismissed.current === found.start) return setSlash(null);
    if (found.query !== slash?.query) setActive(0);
    setSlash(found);
  };

  const closeList = () => {
    if (slash) dismissed.current = slash.start;
    setSlash(null);
  };

  // Entra na caixa com os dados do cliente e do processo; quem envia é a pessoa.
  const insert = useMutation({
    mutationFn: async ({ reply }: { reply: QuickReply; at: Slash; before: string }) =>
      /\{\{/.test(reply.body)
        ? (await api.post<{ body: string }>(`/whatsapp/conversations/${id}/fill`, { body: reply.body })).body
        : reply.body,
    onSuccess: (body, { reply, at, before }) => {
      // O texto mudou enquanto os dados chegavam: não escreve por cima do que a pessoa digitou.
      if (input.current && input.current.value !== before) return;
      const next = replaceRange(at.start, at.end, body);
      const gap = missingVariables(body)[0];
      const from = gap ? next.indexOf(gap, at.start) : at.start + body.length;
      focusAt(from, gap ? from + gap.length : from);
      if (reply.attachment) setWithFile(reply);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const choose = (reply: QuickReply | undefined) => {
    if (!reply || !slash || insert.isPending) return;
    insert.mutate({ reply, at: slash, before: text });
    setSlash(null);
  };

  const suggest = useMutation({
    mutationFn: (_before: string) => api.post<{ text: string }>(`/whatsapp/conversations/${id}/suggest`),
    onSuccess: ({ text: suggested }, before) => {
      // A pessoa escreveu enquanto a sugestão era gerada: o texto dela fica, e a sugestão espera a escolha.
      if (input.current && input.current.value !== before) {
        toast.info('A sugestão ficou pronta. Seu texto foi mantido.', {
          label: 'Usar a sugestão',
          onClick: () => textInput.setInput(suggested),
        });
        return;
      }
      textInput.setInput(suggested);
      focusAt(suggested.length);
      if (before.trim())
        toast.info('A sugestão entrou no lugar do seu texto.', {
          label: 'Desfazer',
          onClick: () => textInput.setInput(before),
        });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  /** Pelo menu: põe a barra no lugar do cursor e abre a lista. */
  const openReplies = () => {
    const el = input.current;
    const at = el?.selectionStart ?? text.length;
    const lead = at > 0 && !/\s/.test(text[at - 1]) ? ' /' : '/';
    const next = replaceRange(at, el?.selectionEnd ?? at, lead);
    dismissed.current = null;
    detect(next, at + lead.length);
    focusAt(at + lead.length);
  };

  const canSend =
    !insert.isPending &&
    !suggest.isPending &&
    !missing.length &&
    !tooLong &&
    text.trim() !== '/' &&
    (!!text.trim() || files.length > 0 || !!withFile);

  const submit = (message: PromptInputMessage) => {
    if (!canSend) return false;
    const body = message.text.trim();
    const quoted = replyTo && quoteOf(replyTo);
    if (withFile)
      void send(
        qc,
        id,
        {
          kind: 'text',
          body,
          quickReplyId: withFile.id,
          attachmentName: withFile.attachment?.name,
        },
        quoted,
      );
    // Um arquivo por mensagem, como no aplicativo: o texto acompanha o primeiro, que é o da resposta rápida, se houver.
    message.files.forEach((f, n) => {
      const first = n === 0 && !withFile;
      if (f.file)
        void send(qc, id, { kind: 'file', body: first ? body : '', file: f.file }, first ? quoted : null);
    });
    if (!withFile && !message.files.length) void send(qc, id, { kind: 'text', body }, quoted);
    setWithFile(null);
    setSlash(null);
    setDraft(id, '');
    onReplyDone();
  };

  const sendVoice = () => {
    if (!recorder.recording) return;
    const { file, seconds } = recorder.recording;
    void send(qc, id, { kind: 'voice', file, seconds }, replyTo && quoteOf(replyTo));
    recorder.discard();
    onReplyDone();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (slash) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (options.length)
          setActive((activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
        return;
      }
      if (((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') && options.length) {
        e.preventDefault();
        choose(options[activeIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeList();
        return;
      }
    }
    if (e.key === 'Escape' && replyTo) {
      e.preventDefault();
      onReplyDone();
    }
  };

  if (recorder.state !== 'idle')
    return (
      <div
        role="group"
        aria-label="Mensagem de voz"
        className="flex min-h-[52px] items-center gap-2 rounded-3xl border border-border bg-muted/50 px-2 py-1.5"
      >
        <IconButton
          label="Descartar gravação"
          variant="ghost"
          className="no-fill size-10 rounded-full!"
          onClick={recorder.discard}
        >
          <Icon name="trash-alt" />
        </IconButton>
        {recorder.state === 'ready' && recorder.recording ? (
          <AudioPlayer
            url={recorder.recording.url}
            blob={recorder.recording.file}
            seconds={recorder.recording.seconds}
            label="Ouvir a gravação"
            className="ml-auto w-72 max-w-full flex-initial pb-4"
          />
        ) : (
          <p className="m-0 flex min-w-0 flex-1 items-center justify-end gap-2 text-sm">
            <span aria-hidden className="size-2.5 rounded-full bg-destructive motion-safe:animate-pulse" />
            {recorder.state === 'asking' ? (
              'Aguardando o microfone…'
            ) : (
              <>
                <span role="status" className="sr-only">
                  Gravando
                </span>
                <span className="tabular-nums">
                  {duration(recorder.seconds)} de {duration(MAX_SECONDS)}
                </span>
              </>
            )}
          </p>
        )}
        {recorder.state === 'recording' && (
          <IconButton
            label="Parar"
            variant="ghost"
            className="no-fill size-10 rounded-full! text-destructive"
            onClick={recorder.stop}
          >
            <Icon name="stop-circle" />
          </IconButton>
        )}
        {recorder.state === 'ready' && (
          <IconButton label="Enviar" variant="default" className="size-10 rounded-full!" onClick={sendVoice}>
            <Icon name="paper-plane" />
          </IconButton>
        )}
      </div>
    );

  return (
    <div
      ref={root}
      className="relative"
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={() => setDragging(false)}
    >
      {slash && (
        <div className={`${LIST_PANEL} inset-x-0`}>
          <ul id={listId} role="listbox" aria-label="Respostas rápidas" className={LIST_OPTIONS}>
            {options.map((r, n) => (
              <li key={r.id} role="presentation" className="group/reply flex items-center">
                <div
                  id={optionId(n)}
                  role="option"
                  aria-selected={n === activeIndex}
                  tabIndex={-1}
                  className={optionClass(n === activeIndex)}
                  // O foco fica no campo de texto: o clique escolhe sem tirá-lo de lá.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => n !== activeIndex && setActive(n)}
                  onClick={() => choose(r)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">
                      {r.shortcut ? `/${r.shortcut}` : r.name}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {r.body || r.attachment?.name}
                    </span>
                  </span>
                  {r.attachment && (
                    <>
                      <Tooltip content={r.attachment.name}>
                        <span
                          aria-hidden
                          className="flex size-8 shrink-0 items-center justify-center rounded-control-md bg-muted"
                        >
                          <Icon name={r.attachment.type === 'image' ? 'file-image' : 'paperclip'} size="sm" />
                        </span>
                      </Tooltip>
                      <span className="sr-only">Com anexo</span>
                    </>
                  )}
                </div>
                {r.canEdit && (
                  <IconButton
                    label={`Editar ${r.shortcut ? `/${r.shortcut}` : r.name}`}
                    variant="ghost"
                    size="icon-xs"
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      closeList();
                      onManageReplies({ edit: r });
                    }}
                  >
                    <Icon name="edit" />
                  </IconButton>
                )}
              </li>
            ))}
            {!options.length && (
              <li role="presentation" className="px-3 py-2 text-xs text-muted-foreground">
                {replies.isLoading
                  ? 'Carregando…'
                  : replies.isError
                    ? errorMessage(replies.error)
                    : slash.query
                      ? `Nenhuma resposta rápida com “${slash.query}”.`
                      : 'Nenhuma resposta rápida ainda. Crie a primeira e use com a barra.'}
              </li>
            )}
          </ul>
          <div className={LIST_FOOT} onMouseDown={(e) => e.preventDefault()}>
            <Button
              size="sm"
              variant="ghost"
              icon={<Icon name="plus" />}
              onClick={() => {
                const query = slash.query;
                closeList();
                onManageReplies({ create: options.length ? '' : query });
              }}
            >
              {slash.query && !options.length && replies.isSuccess
                ? `Criar /${slash.query}`
                : 'Nova resposta rápida'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => {
                closeList();
                onManageReplies({});
              }}
            >
              Gerenciar
            </Button>
          </div>
        </div>
      )}
      <PromptInput
        multiple
        onSubmit={submit}
        className="captain-composer wa-composer"
        data-dragging={dragging || undefined}
      >
        {(files.length > 0 || withFile || replyTo) && (
          <PromptInputHeader data-composer-area="header" className="flex-col items-stretch gap-1.5 p-[3px]">
            {replyTo && (
              <div role="group" aria-label="Respondendo" className="wa-replying">
                <span className="wa-quote">
                  <Quote quoted={quoteOf(replyTo)} contactName={conversation.name} />
                </span>
                <IconButton
                  label="Cancelar resposta"
                  variant="ghost"
                  className="no-fill mx-3 size-10 self-center rounded-full!"
                  onClick={onReplyDone}
                >
                  <Icon name="times" className="size-5!" />
                </IconButton>
              </div>
            )}
            {withFile?.attachment && (
              <div className="flex w-fit max-w-full items-center gap-1.5 rounded-control-sm border border-border bg-muted py-0.5 pr-1 pl-2 text-xs">
                <Icon name="paperclip" size="xs" aria-hidden />
                <span className="truncate">{withFile.attachment.name}</span>
                <IconButton
                  label={`Tirar ${withFile.attachment.name}`}
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setWithFile(null)}
                >
                  <Icon name="times" />
                </IconButton>
              </div>
            )}
            <PromptInputAttachments role="list" aria-label="Arquivos anexados" className="gap-1.5 p-0">
              {(file) => <PromptInputAttachment role="listitem" data={file} />}
            </PromptInputAttachments>
          </PromptInputHeader>
        )}
        <PromptInputBody>
          <PromptInputTextarea
            ref={input}
            rows={1}
            aria-label="Mensagem"
            aria-autocomplete="list"
            aria-controls={slash ? listId : undefined}
            aria-activedescendant={slash && options.length ? optionId(activeIndex) : undefined}
            aria-invalid={tooLong || missing.length > 0 || undefined}
            placeholder="Digite uma mensagem ou / para respostas rápidas"
            data-composer-area="input"
            className="max-h-36 min-h-10 px-2 py-2.5"
            onChange={(e) => detect(e.target.value, e.target.selectionStart ?? e.target.value.length)}
            onSelect={(e) => {
              const el = e.currentTarget;
              if (el.selectionStart === el.selectionEnd) detect(el.value, el.selectionStart);
            }}
            onBlur={(e) => {
              if (!root.current?.contains(e.relatedTarget as Node | null)) setSlash(null);
            }}
            onKeyDown={onKeyDown}
          />
        </PromptInputBody>
        <PromptInputTools data-composer-area="tools" className="gap-0">
          <Dropdown
            trigger={(p) => (
              <ToolButton {...p} label="Anexar e mais opções">
                <Icon name="plus" className="size-6!" aria-hidden />
              </ToolButton>
            )}
            items={[
              {
                label: 'Fotos, vídeos e documentos',
                icon: <Icon name="paperclip" />,
                disabled: files.length >= MAX_FILES,
                onClick: attachments.openFileDialog,
              },
              { label: 'Respostas rápidas', icon: <Icon name="bolt" />, onClick: openReplies },
              { label: 'Enviar modelo', icon: <Icon name="file-alt" />, onClick: onTemplate },
            ]}
          />
          <span ref={emojiButton} className="inline-flex">
            <ToolButton label="Emojis" aria-expanded={emoji} onClick={() => setEmoji((v) => !v)}>
              <Icon name="smile" className="size-6!" aria-hidden />
            </ToolButton>
          </span>
        </PromptInputTools>
        <div data-composer-area="submit" className="flex items-center">
          {canSuggest && (
            <ToolButton
              label="Sugerir resposta"
              disabled={suggest.isPending}
              aria-busy={suggest.isPending || undefined}
              onClick={() => suggest.mutate(text)}
            >
              {suggest.isPending ? (
                <Spinner className="size-5" />
              ) : (
                <Icon name="sparkles" className="size-[22px]!" aria-hidden />
              )}
            </ToolButton>
          )}
          {/* Como no WhatsApp: o microfone com a caixa vazia e, havendo o que enviar, o botão de enviar no lugar dele. */}
          {!text.trim() && !files.length && !withFile ? (
            <ToolButton
              label="Gravar mensagem de voz"
              onClick={() => {
                setEmoji(false);
                void recorder.start();
              }}
            >
              <Icon name="microphone" className="size-6!" aria-hidden />
            </ToolButton>
          ) : (
            <Tooltip key="enviar" content="Enviar">
              <PromptInputSubmit title={undefined} disabled={!canSend}>
                <Icon name="paper-plane" className="size-5!" aria-hidden />
              </PromptInputSubmit>
            </Tooltip>
          )}
        </div>
      </PromptInput>
      {(missing.length > 0 || tooLong) && (
        <p role="status" className="m-0 px-1 pt-1.5 text-xs text-destructive">
          {missing.length > 0
            ? `Complete antes de enviar: ${missing.map(variableLabel).join(', ')}.`
            : `O texto tem ${text.trim().length.toLocaleString('pt-BR')} caracteres; o limite é ${limit.toLocaleString('pt-BR')}.`}
        </p>
      )}
      <EmojiPicker anchor={emojiButton} open={emoji} onClose={() => setEmoji(false)} onPick={insertAtCaret} />
    </div>
  );
}
