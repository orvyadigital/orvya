import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Dropdown,
  useFileSources,
  Icon,
  IconButton,
  MarkedInput,
  useConfirm,
  useToast,
  type MarkedInputHandle,
  type MenuItem,
} from '@orvya/ui';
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
  type PromptInputFile,
  type PromptInputMessage,
} from '@/components/ai-elements/prompt-input';
import {
  OrvyaDocumentPicker,
  orvyaDocumentFileName,
  type OrvyaDocumentRef,
} from '@/components/OrvyaDocumentPicker';
import { api, errorMessage } from '@/lib/api';
import { AssistantLogo } from '@/modules/captain/brand';
import type { ConversationDetail, Message, QuickReply } from './api';
import { AttachIcon } from './AttachIcon';
import { AudioPlayer } from './AudioPlayer';
import { ExpandButton, type BoxSize } from './BoxCard';
import { getDraft, setDraft, watchDraft } from './drafts';
import { EmojiPicker } from './EmojiPicker';
import { FormatBar, styleOfKey } from './FormatBar';
import { Glyph, Inserters, type Inserter } from './Inserters';
import { duration, fileProblem, missingVariables, variableLabel } from './format';
import { send } from './outbox';
import { Quote, quoteOf } from './Quote';
import { breakLine, fromHtml, toggleBlock, toggleStyle, type TextEdit } from './richText';
import { SendStage, type StageItem } from './SendStage';
import { useMentions } from './useMentions';
import { useSlashReplies, type OpenReplies } from './useSlashReplies';
import { MAX_SECONDS, useRecorder } from './useRecorder';

/** Inserções na barra enquanto a pessoa não escolher as dela. */
const PINNED = ['emoji', 'attach', 'voice', 'suggest'];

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

export type SentThen = 'close' | 'snooze';

export interface ComposerProps {
  conversation: ConversationDetail;
  replyTo: Message | null;
  onReplyDone: () => void;
  /** Botão Sugerir resposta: só com o Orvya IA ligado neste número. */
  canSuggest: boolean;
  /** Ausente no número por QR Code, que não envia modelos. */
  onTemplate?: () => void;
  onManageReplies: OpenReplies;
  /** Depois de a mensagem sair: fechar a conversa ou escolher até quando adiar. */
  onSentThen?: (then: SentThen) => void;
  /** A conversa abaixo do cabeçalho: recebe os arquivos arrastados e é coberta pela tela de envio. */
  stage?: HTMLElement | null;
  /** Ampliar a caixa; ausente onde ela não cresce. */
  size?: BoxSize;
}

/**
 * Caixa da resposta: o campo em cima e, embaixo, os comandos e as inserções que a pessoa fixou (Inserters), com o ampliar e o
 * enviar à direita. Arquivos anexados abrem a tela de envio (SendStage).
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

/** Arquivo que sai do cadastro (resposta rápida ou documento do Orvya), anexado à mensagem. */
function Attached({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <div className="flex w-fit max-w-full min-w-0 items-center gap-1.5 rounded-control-sm border border-border bg-muted py-0.5 pr-1 pl-2 text-xs">
      <Icon name="paperclip" size="xs" aria-hidden />
      <span className="truncate">{name}</span>
      <IconButton
        label={`Tirar ${name}`}
        variant="ghost"
        size="icon-xs"
        className="no-fill wa-mini-button"
        onClick={onRemove}
      >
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
  onSentThen,
  stage,
  size,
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
  const picker = useRef<HTMLInputElement>(null);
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
  /** O painel das respostas rápidas fica na página: a janela ampliada sai da frente. */
  const manageReplies: OpenReplies = (open) => {
    size?.onExpand(false);
    onManageReplies(open);
  };
  const quick = useSlashReplies({
    conversationId: id,
    input,
    onInserted: (reply) => reply.attachment && setWithFile(reply),
    onManage: manageReplies,
  });
  const mentions = useMentions({ conversation, input });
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
  // Os arquivos abrem a tela de envio, que cobre a conversa: a janela da caixa sai da frente.
  const onExpand = size?.onExpand;
  const staged = attached > 0;
  useEffect(() => {
    if (staged) onExpand?.(false);
  }, [staged, onExpand]);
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

  /** O que fazer depois do envio pedido agora. */
  const then = useRef<SentThen | null>(null);
  const sendThen = (next: SentThen | null) => {
    then.current = next;
    root.current?.querySelector('form')?.requestSubmit();
  };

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
  useEffect(() => watchDraft(id, setText));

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
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const canSend =
    !quick.pending && !suggest.isPending && !problem && text.trim() !== '/' && (!!text.trim() || !!withFile);

  const addDocuments = (picked: OrvyaDocumentRef[]) => {
    const fresh = picked.filter((p) => !documents.some((d) => d.id === p.id));
    const room = Math.max(0, MAX_FILES - attached);
    if (fresh.length > room) toast.warning(`Envie até ${MAX_FILES} arquivos por vez.`);
    setDocuments([...documents, ...fresh.slice(0, room)]);
  };

  const submit = (message: PromptInputMessage) => {
    const next = then.current;
    then.current = null;
    // Com arquivos anexados, quem envia é a tela por cima.
    if (!canSend || attached) return false;
    const body = message.text.trim();
    const sent = send(
      qc,
      id,
      {
        kind: 'text',
        body,
        mentions: mentions.of(body),
        ...(withFile && { quickReplyId: withFile.id, attachmentName: withFile.attachment?.name }),
      },
      replyTo && quoteOf(replyTo),
    );
    // Só depois de sair: o envio reabre a conversa, e a que falhou não pode ficar escondida.
    if (next) void sent.then((ok) => ok && onSentThen?.(next));
    setWithFile(null);
    quick.hide();
    mentions.hide();
    setDraft(id, '');
    onReplyDone();
    onExpand?.(false);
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
  /** Abre a escolha de arquivos só com o tipo pedido. */
  const pick = (accept: string) => () => {
    if (!picker.current) return;
    picker.current.accept = accept;
    picker.current.click();
  };
  const full = attached >= MAX_FILES;
  const sources = useFileSources();
  const pickFrom = (source: (typeof sources)[number]) =>
    void source.pick({ multiple: true }).then((picked) => picked.length && attachments.add(picked));
  const addOptions: MenuItem[] = [
    {
      label: 'Documento',
      icon: <AttachIcon name="document" />,
      disabled: full,
      onClick: attachments.openFileDialog,
    },
    {
      label: 'Fotos e vídeos',
      icon: <AttachIcon name="media" />,
      disabled: full,
      onClick: pick('image/*,video/*'),
    },
    {
      label: 'Áudio',
      icon: <AttachIcon name="audio" />,
      disabled: full,
      onClick: pick('audio/*'),
    },
    { separator: true },
    {
      label: 'Documento do Orvya',
      icon: <AttachIcon name="orvya" />,
      disabled: full,
      onClick: () => setPickingDocuments(true),
    },
    ...sources.map((source) => ({
      label: source.label,
      icon: source.icon,
      locked: source.locked,
      disabled: full,
      onClick: () => pickFrom(source),
    })),
  ];

  const inserters: Inserter[] = [
    { key: 'replies', label: 'Resposta rápida', icon: <Glyph name="bookmark" />, run: quick.open },
    {
      key: 'emoji',
      label: 'Emojis',
      icon: <Icon name="smile" />,
      anchor: emojiButton,
      expanded: emoji,
      run: () => setEmoji((v) => !v),
    },
    {
      key: 'attach',
      label: 'Anexar arquivo',
      icon: <Icon name="paperclip" />,
      disabled: full,
      run: attachments.openFileDialog,
    },
    {
      key: 'media',
      label: 'Fotos e vídeos',
      icon: <Icon name="image" />,
      disabled: full,
      run: pick('image/*,video/*'),
    },
    { key: 'audio', label: 'Áudio', icon: <Glyph name="sound" />, disabled: full, run: pick('audio/*') },
    {
      key: 'document',
      label: 'Documento do Orvya',
      icon: <Icon name="file-alt" />,
      disabled: full,
      run: () => setPickingDocuments(true),
    },
    ...sources.map((source) => ({
      key: `source:${source.label}`,
      label: source.label,
      icon: source.icon,
      locked: source.locked,
      disabled: full,
      run: () => pickFrom(source),
    })),
    // A voz vai sozinha: com texto na caixa, o microfone espera.
    {
      key: 'voice',
      label: 'Gravar mensagem de voz',
      icon: <Icon name="microphone" />,
      disabled: !!text.trim() || !!withFile,
      run: () => {
        setEmoji(false);
        void recorder.start();
      },
    },
    // Só com a caixa vazia: a sugestão é a mensagem inteira.
    ...(canSuggest && (!text.trim() || suggest.isPending)
      ? [
          {
            key: 'suggest',
            label: 'Sugerir resposta',
            icon: <AssistantLogo tamanho={16} estado={suggest.isPending ? 'pensando' : 'parado'} rotulo="" />,
            disabled: suggest.isPending,
            busy: suggest.isPending,
            run: () => suggest.mutate(text),
          },
        ]
      : []),
    ...(onTemplate
      ? [
          {
            key: 'template',
            label: 'Enviar modelo',
            icon: <Icon name="whatsapp" />,
            run: () => {
              onExpand?.(false);
              onTemplate();
            },
          },
        ]
      : []),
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
    if (quick.onKeyDown(e) || mentions.onKeyDown(e)) return true;
    const style = styleOfKey(e);
    if (style) {
      edit(toggleStyle(el.value, el.selectionStart, el.selectionEnd, style));
      return used();
    }
    if (e.key === 'Enter') {
      const closing = e.shiftKey && (e.ctrlKey || e.metaKey) && !!onSentThen;
      if (e.shiftKey && !closing) edit(breakLine(el.value, el.selectionStart, el.selectionEnd));
      else {
        // A última letra pode ainda não ter chegado à tela: o envio lê o texto de lá.
        if (el.value !== text) flushSync(() => textInput.setInput(el.value));
        sendThen(closing ? 'close' : null);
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
      <div role="group" aria-label="Mensagem de voz" className="wa-voice">
        <IconButton
          label="Descartar gravação"
          variant="ghost"
          className="no-fill wa-tool wa-plain"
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
            className="w-72 max-w-full flex-initial pb-4"
          />
        ) : (
          <p className="m-0 flex min-w-0 items-center gap-2 text-sm">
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
            className="no-fill wa-tool wa-danger"
            onClick={recorder.stop}
          >
            <Icon name="stop-circle" />
          </IconButton>
        )}
        {recorder.state === 'ready' && (
          <Button size="sm" onClick={sendVoice}>
            Enviar
          </Button>
        )}
      </div>
    );

  return (
    <div
      ref={root}
      className="wa-foot relative"
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        quick.hide();
        mentions.hide();
        setSelected(null);
      }}
    >
      {quick.list}
      {mentions.list}
      <PromptInput multiple onSubmit={submit} className="captain-composer">
        {(withFile || replyTo) && (
          <PromptInputHeader
            data-composer-area="header"
            className="flex-col items-stretch gap-1.5 px-1.5 pt-1.5 pb-0"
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
                  className="no-fill wa-mini-button mx-2 self-center"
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
              marks={mentions.marks}
              ariaLabel="Mensagem"
              placeholder="Use Ctrl+K para os comandos ou / para as respostas rápidas"
              aria={{
                ...(mentions.on ? mentions.aria : quick.aria),
                'aria-invalid': problem ? 'true' : undefined,
              }}
              onChange={(value, { start }) => {
                textInput.setInput(value);
                quick.detect(value, start);
                mentions.detect(value, start);
              }}
              onSelect={({ start, end }) => {
                setSelected(start === end ? null : { start, end });
                if (start !== end || !input.current) return;
                quick.detect(input.current.value, start);
                mentions.detect(input.current.value, start);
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
          <Inserters box="reply" pinned={PINNED} items={inserters} />
        </PromptInputTools>
        <div data-composer-area="submit" className="flex items-center gap-1">
          {size && <ExpandButton {...size} />}
          <div className="wa-send">
            <PromptInputSubmit title={undefined} disabled={!canSend} size="sm">
              Enviar
            </PromptInputSubmit>
            {onSentThen && (
              <Dropdown
                align="end"
                trigger={(p) => (
                  <PromptInputButton
                    {...p}
                    aria-label="Outras formas de enviar"
                    variant="default"
                    size="icon-xs"
                    disabled={!canSend}
                  >
                    <Icon name="sort-desc" aria-hidden />
                  </PromptInputButton>
                )}
                items={[
                  {
                    label: 'Enviar e fechar',
                    icon: <Icon name="archive" />,
                    onClick: () => sendThen('close'),
                  },
                  { label: 'Enviar e adiar', icon: <Icon name="moon" />, onClick: () => sendThen('snooze') },
                ]}
              />
            )}
          </div>
        </div>
      </PromptInput>
      {selected && !pressing && !quick.on && !mentions.on && (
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
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          attachments.add(Array.from(e.currentTarget.files ?? []));
          // Escolher de novo o mesmo arquivo também conta.
          e.currentTarget.value = '';
        }}
      />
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
            conversationId={id}
            onManageReplies={onManageReplies}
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
