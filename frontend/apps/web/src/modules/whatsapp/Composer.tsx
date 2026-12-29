import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Dropdown,
  Icon,
  IconButton,
  MarkedInput,
  Tooltip,
  useConfirm,
  useToast,
  type MarkedInputHandle,
  type MenuItem,
} from '@orvya/ui';
import { Spinner } from '@orvya/ui/shadcn/spinner';
import {
  PromptInput,
  PromptInputBody,
  PromptInputButton,
  PromptInputHeader,
  PromptInputProvider,
  PromptInputSubmit,
  PromptInputTools,
  pastedFiles,
  usePromptInputController,
  type PromptInputButtonProps,
  type PromptInputFile,
  type PromptInputMessage,
} from '@/components/ai-elements/prompt-input';
import {
  OrvyaDocumentPicker,
  orvyaDocumentFileName,
  type OrvyaDocumentRef,
} from '@/components/OrvyaDocumentPicker';
import { api, errorMessage } from '@/lib/api';
import { useQuickReplies, type ConversationDetail, type Message, type QuickReply } from './api';
import { AudioPlayer } from './AudioPlayer';
import { getDraft, setDraft } from './drafts';
import { EmojiPicker } from './EmojiPicker';
import { FormatBar, styleOfKey } from './FormatBar';
import { duration, fileProblem, missingVariables, variableLabel } from './format';
import { LIST_FOOT, LIST_OPTIONS, LIST_PANEL, optionClass } from './listPanel';
import { send } from './outbox';
import { Quote, quoteOf } from './Quote';
import { findSlash, matchReplies, type Slash } from './quickTrigger';
import { breakLine, composerMarks, fromHtml, toggleBlock, toggleStyle, type TextEdit } from './richText';
import { SendStage, type StageItem } from './SendStage';
import { MAX_SECONDS, useRecorder } from './useRecorder';

const MAX_FILES = 10;
const MAX_TEXT = 4096;
/** Texto que acompanha foto, vídeo ou documento: a Meta aceita menos que numa mensagem comum. */
const MAX_CAPTION = 1024;
const MAX_DOCUMENT_BYTES = 25 * 1_048_576;

/** Documento do Orvya que o WhatsApp não recebe; o tipo do arquivo quem confere é o servidor. */
const refuseDocument = (doc: OrvyaDocumentRef) =>
  doc.kind === 'LINK'
    ? 'link, sem arquivo para enviar'
    : (doc.sizeBytes ?? 0) > MAX_DOCUMENT_BYTES
      ? 'passa de 25 MB'
      : null;

export interface ComposerProps {
  conversation: ConversationDetail;
  replyTo: Message | null;
  onReplyDone: () => void;
  /** Botão Sugerir resposta: só com o Orvya IA ligado neste número. */
  canSuggest: boolean;
  /** Ausente no número por QR Code, que não envia modelos. */
  onTemplate?: () => void;
  onManageReplies: (open: { create?: string; edit?: QuickReply } | null) => void;
  /** A conversa abaixo do cabeçalho: recebe os arquivos arrastados e é coberta pela tela de envio. */
  stage?: HTMLElement | null;
}

/**
 * Caixa da conversa, com o contorno da do Orvya IA (captain-assistant.css), numa linha que cresce com o texto: o + (arquivos,
 * respostas e modelos), emojis, sugestão e voz à esquerda, o campo no meio e o enviar à direita. Arquivos anexados abrem a
 * tela de envio (SendStage).
 */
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
      <PromptInputButton aria-label={label} size="icon-xs" {...props} />
    </Tooltip>
  );
}

/** Arquivo que sai do cadastro (resposta rápida ou documento do Orvya), anexado à mensagem. */
function Attached({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <div className="flex w-fit max-w-full min-w-0 items-center gap-1.5 rounded-control-sm border border-border bg-muted py-0.5 pr-1 pl-2 text-xs">
      <Icon name="paperclip" size="xs" aria-hidden />
      <span className="truncate">{name}</span>
      <IconButton label={`Tirar ${name}`} variant="ghost" size="icon-xs" onClick={onRemove}>
        <Icon name="times" />
      </IconButton>
    </div>
  );
}

function Box({
  conversation,
  replyTo,
  onReplyDone,
  canSuggest,
  onTemplate,
  onManageReplies,
  stage,
}: ComposerProps) {
  const id = conversation.id;
  const qc = useQueryClient();
  const toast = useToast();
  const { textInput, attachments } = usePromptInputController();
  const text = textInput.value;
  const files = attachments.files;
  const input = useRef<MarkedInputHandle>(null);
  const root = useRef<HTMLDivElement>(null);
  const emojiButton = useRef<HTMLSpanElement>(null);
  /** Lista fechada com Escape: não reabre enquanto a mesma "/" continuar no texto. */
  const dismissed = useRef<number | null>(null);
  const [slash, setSlash] = useState<Slash | null>(null);
  const [active, setActive] = useState(0);
  const [emoji, setEmoji] = useState(false);
  /** Trecho selecionado: a cápsula de formatação aparece sobre ele. */
  const [selected, setSelected] = useState<{ start: number; end: number } | null>(null);
  /** Arrastando para selecionar: a cápsula espera o botão do mouse subir. */
  const [pressing, setPressing] = useState(false);
  /** Resposta rápida com anexo escolhida: o arquivo sai do cadastro, com o texto da caixa junto. */
  const [withFile, setWithFile] = useState<QuickReply | null>(null);
  /** Documentos do Orvya anexados: o arquivo sai do cadastro, sem passar pelo navegador. */
  const [documents, setDocuments] = useState<OrvyaDocumentRef[]>([]);
  const [pickingDocuments, setPickingDocuments] = useState(false);
  const [dragging, setDragging] = useState(false);
  /** Legendas dos arquivos anexados. Sem uma, o primeiro leva o texto que já estava na caixa. */
  const [captions, setCaptions] = useState<Record<string, string>>({});
  /** O arquivo que ficou com o texto da caixa: outro anexado depois não o toma. */
  const lead = useRef<string | null>(null);
  const confirm = useConfirm();
  const recorder = useRecorder((message) => toast.error(message));
  const replies = useQuickReplies();
  const listId = useId();
  const optionId = (n: number) => `${listId}-o${n}`;

  const options = slash ? matchReplies(replies.data ?? [], slash.query) : [];
  const activeIndex = Math.min(active, Math.max(0, options.length - 1));
  const items: StageItem[] = [
    ...documents.map((d) => ({ id: d.id, name: orvyaDocumentFileName(d), size: d.sizeBytes })),
    ...files.map((f) => ({
      id: f.id,
      name: f.filename ?? 'Arquivo',
      size: f.file?.size ?? null,
      file: f.file,
    })),
  ];
  const attached = items.length;
  if (!items.some((i) => i.id === lead.current)) lead.current = items[0]?.id ?? null;
  const captionOf = (itemId: string) =>
    captions[itemId] ?? (itemId === lead.current && !withFile ? text : '');
  const problemOf = (value: string, limit: number) => {
    const gaps = missingVariables(value);
    if (gaps.length) return `Complete antes de enviar: ${gaps.map(variableLabel).join(', ')}.`;
    const { length } = value.trim();
    return length > limit
      ? `O texto tem ${length.toLocaleString('pt-BR')} caracteres; o limite é ${limit.toLocaleString('pt-BR')}.`
      : null;
  };
  const problem = problemOf(text, withFile ? MAX_CAPTION : MAX_TEXT);

  useEffect(() => setDraft(id, text), [id, text]);

  useEffect(() => {
    if (replyTo) input.current?.focus();
  }, [replyTo]);

  // Arquivos arrastados para qualquer ponto da conversa.
  const { add } = attachments;
  const idle = recorder.state === 'idle';
  useEffect(() => {
    if (!stage || !idle) return;
    const holdsFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const over = (e: DragEvent) => {
      if (!holdsFiles(e)) return;
      e.preventDefault();
      setDragging(true);
    };
    const leave = (e: DragEvent) => {
      if (!stage.contains(e.relatedTarget as Node | null)) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      setDragging(false);
      // A caixa já recebe sozinha o que cai em cima dela.
      if (!holdsFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      if (e.dataTransfer?.files.length) add(e.dataTransfer.files);
    };
    stage.addEventListener('dragover', over);
    stage.addEventListener('dragleave', leave);
    stage.addEventListener('drop', drop);
    return () => {
      setDragging(false);
      stage.removeEventListener('dragover', over);
      stage.removeEventListener('dragleave', leave);
      stage.removeEventListener('drop', drop);
    };
  }, [stage, idle, add]);

  useEffect(() => {
    const up = () => setPressing(false);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);

  useEffect(() => {
    if (slash) document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, slash]);

  /** Espera o menu ou a janela que estava aberta devolver o foco. */
  const focus = () => requestAnimationFrame(() => input.current?.focus());

  const edit = (change: TextEdit | null) => {
    if (change) input.current?.replaceRange(change.from, change.to, change.insert, change.select);
  };

  const insertAtCaret = (insert: string) => {
    const el = input.current;
    if (!el) return;
    el.replaceRange(el.selectionStart, el.selectionEnd, insert);
    focus();
  };

  /** Troca o texto inteiro. Sem o campo na tela (gravando uma mensagem de voz), guarda para quando ele voltar. */
  const setText = (next: string) => {
    if (input.current) input.current.replaceRange(0, input.current.value.length, next);
    else textInput.setInput(next);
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
      const gap = missingVariables(body)[0];
      const from = at.start + (gap ? body.indexOf(gap) : body.length);
      input.current?.replaceRange(at.start, at.end, body, [from, from + (gap?.length ?? 0)]);
      focus();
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
          onClick: () => setText(suggested),
        });
        return;
      }
      setText(suggested);
      focus();
      if (before.trim())
        toast.info('A sugestão entrou no lugar do seu texto.', {
          label: 'Desfazer',
          onClick: () => setText(before),
        });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  /** Pelo menu: põe a barra no lugar do cursor e abre a lista. */
  const openReplies = () => {
    const el = input.current;
    if (!el) return;
    const at = el.selectionStart;
    dismissed.current = null;
    el.replaceRange(at, el.selectionEnd, at > 0 && !/\s/.test(el.value[at - 1]) ? ' /' : '/');
    focus();
  };

  const canSend =
    !insert.isPending &&
    !suggest.isPending &&
    !problem &&
    text.trim() !== '/' &&
    (!!text.trim() || !!withFile);

  const addDocuments = (picked: OrvyaDocumentRef[]) => {
    const fresh = picked.filter((p) => !documents.some((d) => d.id === p.id));
    const room = Math.max(0, MAX_FILES - attached);
    if (fresh.length > room) toast.warning(`Envie até ${MAX_FILES} arquivos por vez.`);
    setDocuments([...documents, ...fresh.slice(0, room)]);
  };

  const submit = (message: PromptInputMessage) => {
    // Com arquivos anexados, quem envia é a tela por cima.
    if (!canSend || attached) return false;
    const body = message.text.trim();
    void send(
      qc,
      id,
      {
        kind: 'text',
        body,
        ...(withFile && { quickReplyId: withFile.id, attachmentName: withFile.attachment?.name }),
      },
      replyTo && quoteOf(replyTo),
    );
    setWithFile(null);
    setSlash(null);
    setDraft(id, '');
    onReplyDone();
  };

  /** Um arquivo por mensagem, como no aplicativo, cada um com a legenda dele; a resposta cita na primeira. */
  const sendItems = () => {
    items.forEach((item, n) => {
      const body = captionOf(item.id).trim();
      const quoted = n === 0 && replyTo ? quoteOf(replyTo) : null;
      if (item.file) void send(qc, id, { kind: 'file', body, file: item.file }, quoted);
      else
        void send(
          qc,
          id,
          { kind: 'document', body, documentId: item.id, name: item.name, size: item.size },
          quoted,
        );
    });
    clearItems();
    // O texto da caixa foi como legenda; o de uma resposta rápida com anexo continua esperando o envio dela.
    if (!withFile) {
      setText('');
      setDraft(id, '');
    }
    onReplyDone();
    focus();
  };
  const clearItems = () => {
    attachments.clear();
    setDocuments([]);
    setCaptions({});
  };
  const removeItem = (itemId: string) => {
    if (documents.some((d) => d.id === itemId)) setDocuments(documents.filter((d) => d.id !== itemId));
    else attachments.remove(itemId);
    if (attached === 1) {
      setCaptions({});
      focus();
    }
  };
  const discardItems = async () => {
    const agreed = await confirm({
      title: 'Descartar os arquivos?',
      message: 'Os arquivos e as legendas não serão enviados. O texto que estava na caixa continua lá.',
      confirmLabel: 'Descartar',
      danger: true,
    });
    if (!agreed) return;
    clearItems();
    focus();
  };
  const addOptions: MenuItem[] = [
    {
      label: 'Fotos, vídeos e documentos',
      icon: <Icon name="file-image" />,
      disabled: attached >= MAX_FILES,
      onClick: attachments.openFileDialog,
    },
    {
      label: 'Documento do Orvya',
      icon: <Icon name="folder-open" />,
      disabled: attached >= MAX_FILES,
      onClick: () => setPickingDocuments(true),
    },
  ];

  const sendVoice = () => {
    if (!recorder.recording) return;
    const { file, seconds } = recorder.recording;
    void send(qc, id, { kind: 'voice', file, seconds }, replyTo && quoteOf(replyTo));
    recorder.discard();
    onReplyDone();
  };

  /** `true`: a tecla já foi usada; as demais seguem para o campo. */
  const onKeyDown = (e: KeyboardEvent): boolean => {
    const el = input.current;
    if (e.isComposing || !el) return false;
    const used = () => {
      e.preventDefault();
      e.stopPropagation();
      return true;
    };
    if (slash) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (options.length)
          setActive((activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
        return used();
      }
      if (((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') && options.length) {
        choose(options[activeIndex]);
        return used();
      }
      if (e.key === 'Escape') {
        closeList();
        return used();
      }
    }
    const style = styleOfKey(e);
    if (style) {
      edit(toggleStyle(el.value, el.selectionStart, el.selectionEnd, style));
      return used();
    }
    if (e.key === 'Enter') {
      if (e.shiftKey) edit(breakLine(el.value, el.selectionStart, el.selectionEnd));
      else {
        // A última letra pode ainda não ter chegado à tela: o envio lê o texto de lá.
        if (el.value !== text) flushSync(() => textInput.setInput(el.value));
        root.current?.querySelector('form')?.requestSubmit();
      }
      return used();
    }
    if (e.key === 'Escape' && (selected || replyTo)) {
      if (selected) setSelected(null);
      else onReplyDone();
      return used();
    }
    return false;
  };

  /** Por cima da conversa inteira. */
  const cover = (node: ReactNode) => (stage ? createPortal(node, stage) : node);

  if (recorder.state !== 'idle')
    return (
      <div
        role="group"
        aria-label="Mensagem de voz"
        className="flex min-h-[50px] items-center gap-2 rounded-2xl border border-border bg-background px-2.5 py-1.5"
      >
        <IconButton label="Descartar gravação" variant="ghost" onClick={recorder.discard}>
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
          <IconButton label="Parar" variant="ghost" className="text-destructive!" onClick={recorder.stop}>
            <Icon name="stop-circle" />
          </IconButton>
        )}
        {recorder.state === 'ready' && (
          <IconButton
            label="Enviar"
            variant="default"
            className="bg-(--captain-button)! text-(--captain-on-button)!"
            onClick={sendVoice}
          >
            <Icon name="paper-plane" />
          </IconButton>
        )}
      </div>
    );

  return (
    <div
      ref={root}
      className="wa-foot relative"
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        setSlash(null);
        setSelected(null);
      }}
    >
      {slash && (
        <div className={`${LIST_PANEL} inset-x-0`}>
          <ul id={listId} role="listbox" aria-label="Respostas rápidas" className={LIST_OPTIONS}>
            {options.map((r, n) => (
              <li
                key={r.id}
                role="presentation"
                className={optionClass(n === activeIndex)}
                // O foco fica no campo de texto: o clique escolhe sem tirá-lo de lá.
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => n !== activeIndex && setActive(n)}
                onClick={() => choose(r)}
              >
                <div
                  id={optionId(n)}
                  role="option"
                  aria-selected={n === activeIndex}
                  tabIndex={-1}
                  className="flex min-w-0 flex-1 items-center gap-3"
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
                    className="no-fill hover:bg-transparent"
                    onClick={(e) => {
                      e.stopPropagation();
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
      <PromptInput multiple onSubmit={submit} className="captain-composer">
        {(withFile || replyTo) && (
          <PromptInputHeader
            data-composer-area="header"
            className="flex-col items-stretch gap-1.5 px-3 pt-2.5 pb-0"
          >
            {replyTo && (
              <div role="group" aria-label="Respondendo" className="wa-replying">
                <span className="wa-quote">
                  <Quote quoted={quoteOf(replyTo)} contactName={conversation.name} />
                </span>
                <IconButton
                  label="Cancelar resposta"
                  variant="ghost"
                  size="icon-xs"
                  className="mx-2 self-center"
                  onClick={onReplyDone}
                >
                  <Icon name="times" />
                </IconButton>
              </div>
            )}
            {withFile?.attachment && (
              <Attached name={withFile.attachment.name} onRemove={() => setWithFile(null)} />
            )}
          </PromptInputHeader>
        )}
        <PromptInputBody>
          <div
            data-composer-area="input"
            className="wa-editor"
            onPointerDown={(e) => e.button === 0 && setPressing(true)}
          >
            <MarkedInput
              ref={input}
              value={text}
              marks={composerMarks}
              ariaLabel="Mensagem"
              placeholder="Digite uma mensagem ou / para respostas rápidas"
              aria={{
                'aria-autocomplete': 'list',
                'aria-controls': slash ? listId : undefined,
                'aria-activedescendant': slash && options.length ? optionId(activeIndex) : undefined,
                'aria-invalid': problem ? 'true' : undefined,
              }}
              onChange={(value, { start }) => {
                textInput.setInput(value);
                detect(value, start);
              }}
              onSelect={({ start, end }) => {
                setSelected(start === end ? null : { start, end });
                if (start === end && input.current) detect(input.current.value, start);
              }}
              onKeyDown={onKeyDown}
              onPaste={(data) => {
                const pasted = pastedFiles(data);
                if (!pasted.length) return fromHtml(data.getData('text/html')) ?? undefined;
                attachments.add(pasted);
                return true;
              }}
            />
          </div>
        </PromptInputBody>
        <PromptInputTools data-composer-area="tools">
          <Dropdown
            trigger={(p) => (
              <ToolButton {...p} label="Anexar e mais opções">
                <Icon name="plus" aria-hidden />
              </ToolButton>
            )}
            items={[
              ...addOptions,
              { label: 'Respostas rápidas', icon: <Icon name="bolt" />, onClick: openReplies },
              {
                label: 'Enviar modelo',
                icon: <Icon name="file-alt" />,
                hidden: !onTemplate,
                onClick: onTemplate,
              },
            ]}
          />
          <span ref={emojiButton} className="inline-flex">
            <ToolButton label="Emojis" aria-expanded={emoji} onClick={() => setEmoji((v) => !v)}>
              <Icon name="smile" aria-hidden />
            </ToolButton>
          </span>
          {canSuggest && (
            <ToolButton
              label="Sugerir resposta"
              disabled={suggest.isPending}
              aria-busy={suggest.isPending || undefined}
              onClick={() => suggest.mutate(text)}
            >
              {suggest.isPending ? <Spinner className="size-5" /> : <Icon name="sparkles" aria-hidden />}
            </ToolButton>
          )}
          {/* A voz vai sozinha: o microfone só aparece com a caixa vazia. */}
          {!text.trim() && !withFile && (
            <ToolButton
              label="Gravar mensagem de voz"
              onClick={() => {
                setEmoji(false);
                void recorder.start();
              }}
            >
              <Icon name="microphone" aria-hidden />
            </ToolButton>
          )}
        </PromptInputTools>
        <div data-composer-area="submit" className="flex items-center">
          <Tooltip content="Enviar">
            <PromptInputSubmit title={undefined} disabled={!canSend} size="icon-xs">
              <Icon name="paper-plane" aria-hidden />
            </PromptInputSubmit>
          </Tooltip>
        </div>
      </PromptInput>
      {selected && !pressing && !slash && (
        <FormatBar
          input={input}
          root={root}
          text={text}
          start={selected.start}
          end={selected.end}
          onStyle={(style) => edit(toggleStyle(text, selected.start, selected.end, style))}
          onBlock={(kind) => edit(toggleBlock(text, selected.start, selected.end, kind))}
        />
      )}
      {problem && !attached && (
        <p role="status" className="m-0 px-1 pt-1.5 text-xs text-destructive">
          {problem}
        </p>
      )}
      <EmojiPicker anchor={emojiButton} open={emoji} onClose={() => setEmoji(false)} onPick={insertAtCaret} />
      <OrvyaDocumentPicker
        open={pickingDocuments}
        onClose={() => setPickingDocuments(false)}
        excludeIds={documents.map((d) => d.id)}
        refuse={refuseDocument}
        onPick={addDocuments}
      />
      {attached > 0 &&
        cover(
          <SendStage
            items={items}
            captionOf={captionOf}
            onCaption={(itemId, value) => setCaptions((all) => ({ ...all, [itemId]: value }))}
            problemOf={(itemId) => problemOf(captionOf(itemId), MAX_CAPTION)}
            addItems={addOptions}
            onFiles={attachments.add}
            onRemove={removeItem}
            onClose={() => void discardItems()}
            onSend={sendItems}
          />,
        )}
      {dragging &&
        cover(
          <div className="wa-drop">
            <p>Solte os arquivos aqui</p>
          </div>,
        )}
    </div>
  );
}
