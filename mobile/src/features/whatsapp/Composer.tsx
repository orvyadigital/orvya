import {
  activeBlock,
  activeStyles,
  fileProblem,
  findSlash,
  matchReplies,
  missingVariables,
  toggleBlock,
  toggleStyle,
  variableLabel,
  type BlockStyle,
  type Slash,
  type TextEdit,
  type TextStyle as Mark,
} from '@orvya/shared/whatsapp';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Button, IconButton } from '@/components/Button';
import type { TextInputRef } from '@/components/Field';
import { Glass, LiquidGlass } from '@/components/Glass';
import { Icon, type IconName } from '@/components/Icon';
import { Row, RowText } from '@/components/Row';
import { Block } from '@/components/Surface';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { shrinkPhoto } from '@/features/assistente/readFile';
import { DocumentPicker, type PickedDocument } from '@/features/documentos/DocumentPicker';
import { documentFileName } from '@/features/documentos/rules';
import { api } from '@/lib/api';
import { haptics } from '@/lib/haptics';
import { pickDocuments, pickMedia, takePhoto, type PickedFile } from '@/lib/files';
import { useBackClose } from '@/lib/useBackClose';
import { alpha, colors, floatingShadow, radius, size, space, typography } from '@/theme';
import { useQuickReplies } from './api';
import { AttachSheet, type AttachAction } from './AttachSheet';
import { getDraft, setDraft } from './drafts';
import { EmojiGrid, EmojiSheet } from './EmojiPanel';
import { PlayMark } from './MessageMedia';
import { send } from './outbox';
import { QuickRepliesSheet, QuickReplyForm, replyName, type ReplyDraft } from './QuickReplies';
import { Quote, quoteOf } from './Quote';
import { applyEdit, caretAfter, continueList, type Selection } from './textInput';
import type { ConversationDetail, Message, QuickReply } from './types';
import { useVoice } from './useVoice';
import { isHandsFree, MIC, MicButton, SendButton, useVoiceDrag, VoiceBar, VoicePanel } from './VoiceBar';

const ANDROID = Platform.OS === 'android';
const MAX_FILES = 10;
const MAX_TEXT = 4096;
/** Texto que acompanha foto, vídeo ou documento: a Meta aceita menos que numa mensagem comum. */
const MAX_CAPTION = 1024;
const MEGA = 1_048_576;
const MAX_DOCUMENT_BYTES = 25 * MEGA;
const MAX_PHOTO_BYTES = 5 * MEGA;
/** Altura do quadro de emojis, perto da do teclado que ele substitui. */
const EMOJI_HEIGHT = 280;

const MARKS: { style: Mark; icon: IconName; label: string }[] = [
  { style: 'bold', icon: 'bold', label: 'Negrito' },
  { style: 'italic', icon: 'italic', label: 'Itálico' },
  { style: 'strike', icon: 'strikethrough', label: 'Riscado' },
  { style: 'code', icon: 'code', label: 'Código' },
];
const BLOCKS: { kind: BlockStyle; icon: IconName; label: string }[] = [
  { kind: 'number', icon: 'list-ol', label: 'Lista numerada' },
  { kind: 'bullet', icon: 'list-ul', label: 'Lista com marcadores' },
  { kind: 'quote', icon: 'quote', label: 'Citação' },
];

/** A lista das respostas rápidas: um bloco solto sobre a conversa no iPhone; no Android, parte da barra da caixa. */
const ListBox = ANDROID ? View : Block;

/**
 * Caixa da conversa. No iPhone, tudo flutua em vidro sobre as mensagens: o "+" à esquerda, o campo no meio, com o adesivo que
 * abre os emojis, e a câmera e o microfone à direita. No Android, tudo dentro da pílula, com os emojis à esquerda, e o botão
 * redondo fora dela: como em cada WhatsApp. Com texto ou arquivo, a câmera sai e o microfone vira o enviar.
 */
export function Composer({
  conversation,
  replyTo,
  onReplyDone,
  canSuggest,
  onTemplate,
}: {
  conversation: ConversationDetail;
  replyTo: Message | null;
  onReplyDone: () => void;
  /** Sugerir resposta: só com o Orvya IA ligado neste número. */
  canSuggest: boolean;
  /** Ausente no número por QR Code, que não envia modelos. */
  onTemplate?: () => void;
}) {
  const { id } = conversation;
  const client = useQueryClient();
  const toast = useToast();
  const window = useWindowDimensions();
  const input = useRef<TextInputRef>(null);
  const [text, setText] = useState(() => getDraft(id));
  const [selection, setSelection] = useState<Selection>({ start: text.length, end: text.length });
  const [slash, setSlash] = useState<Slash | null>(null);
  /** Lista fechada pela pessoa: não reabre enquanto a mesma "/" continuar no texto. */
  const dismissed = useRef<number | null>(null);
  const [files, setFiles] = useState<PickedFile[]>([]);
  /** Documentos do Orvya anexados: o arquivo sai do cadastro, sem passar pelo aparelho. */
  const [documents, setDocuments] = useState<PickedDocument[]>([]);
  /** Resposta rápida com anexo escolhida: o arquivo sai do cadastro, com o texto da caixa junto. */
  const [withFile, setWithFile] = useState<QuickReply | null>(null);
  const [picking, setPicking] = useState(false);
  const [attaching, setAttaching] = useState(false);
  const [emojis, setEmojis] = useState(false);
  const [managing, setManaging] = useState(false);
  const [draft, setReplyDraft] = useState<ReplyDraft | null>(null);
  const [width, setWidth] = useState(window.width);
  const drag = useVoiceDrag();
  const replies = useQuickReplies();
  /** A folha de emojis do iPhone cobre o teclado, que só volta para quem estava escrevendo ou escolheu um. */
  const typing = useRef(false);
  /** O texto de agora, para quem responde depois de uma espera. */
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
    setDraft(id, text);
  }, [id, text]);

  const voice = useVoice({
    onSend: ({ file, sound }) => {
      void send(
        client,
        id,
        { kind: 'voice', file, seconds: Math.round(sound.seconds ?? 0) },
        replyTo && quoteOf(replyTo),
      );
      onReplyDone();
    },
    onHint: (hint) => void toast.info(hint),
    onError: (error) => void toast.error(error),
  });
  const recording = voice.phase !== 'idle';
  const handsFree = isHandsFree(voice.phase);

  const attached = files.length + documents.length;
  const missing = missingVariables(text);
  const limit = attached || withFile ? MAX_CAPTION : MAX_TEXT;
  const length = text.trim().length;
  const hasContent = length > 0 || attached > 0 || !!withFile;

  // Quem responde já quer escrever: o teclado sobe com a citação na caixa.
  const quotedId = replyTo?.id;
  useEffect(() => {
    if (quotedId) input.current?.focus();
  }, [quotedId]);
  useBackClose(ANDROID && emojis, () => setEmojis(false));

  const place = (next: string, select: Selection) => {
    setText(next);
    setSelection(select);
    // O campo só aceita a posição depois de receber o texto novo.
    requestAnimationFrame(() => input.current?.setSelection(select.start, select.end));
  };
  const edit = (change: TextEdit | null) => {
    if (!change) return;
    const end = change.from + change.insert.length;
    const [from, to] = change.select ?? [end, end];
    place(applyEdit(text, change), { start: from, end: to });
  };
  const insertAtCaret = (insert: string) => edit({ from: selection.start, to: selection.end, insert });

  const detect = (value: string, caret: number) => {
    const found = findSlash(value, caret);
    if (!found) dismissed.current = null;
    setSlash(found && dismissed.current !== found.start ? found : null);
  };
  const onChangeText = (next: string) => {
    const list = continueList(text, next);
    if (list) return edit(list);
    setText(next);
    detect(next, caretAfter(text, next));
  };

  const problemOf = ({ name, size: bytes, mime }: PickedFile) =>
    fileProblem({ name, size: bytes, type: mime });
  const add = async (pick: () => Promise<PickedFile[]>) => {
    try {
      const picked = await pick();
      const ready = await Promise.all(
        picked.map((file) =>
          /^image\/(jpeg|png)$/.test(file.mime) ? shrinkPhoto(file, MAX_PHOTO_BYTES) : file,
        ),
      );
      const accepted = ready.filter((file) => {
        const problem = problemOf(file);
        if (problem) toast.error(problem);
        return !problem;
      });
      const room = Math.max(0, MAX_FILES - attached);
      if (accepted.length > room) toast.warning(`Envie até ${MAX_FILES} arquivos por vez.`);
      // A conta vale na hora de juntar: a bandeja pode ter mudado enquanto as fotos eram reduzidas.
      if (accepted.length)
        setFiles((now) => [
          ...now,
          ...accepted.slice(0, Math.max(0, MAX_FILES - documents.length - now.length)),
        ]);
    } catch (error) {
      toast.error(error);
    }
  };
  const addDocuments = (picked: PickedDocument[]) => {
    const fresh = picked.filter((one) => {
      if (documents.some((other) => other.id === one.id)) return false;
      const problem =
        one.kind === 'LINK'
          ? 'é um link, sem arquivo para enviar'
          : (one.sizeBytes ?? 0) > MAX_DOCUMENT_BYTES
            ? 'passa de 25 MB'
            : null;
      if (problem) toast.error(`“${one.description}” ${problem}.`);
      return !problem;
    });
    const room = Math.max(0, MAX_FILES - attached);
    if (fresh.length > room) toast.warning(`Envie até ${MAX_FILES} arquivos por vez.`);
    setDocuments([...documents, ...fresh.slice(0, room)]);
  };
  const gallery = () => void add(() => pickMedia({ limit: Math.max(1, MAX_FILES - attached) }));
  const camera = () => void add(() => takePhoto({ purpose: 'enviar uma foto na conversa' }));

  // Entra na caixa com os dados do cliente e do processo; quem envia é a pessoa.
  const insert = useMutation({
    mutationFn: async ({ reply }: { reply: QuickReply; at: Selection; before: string }) =>
      /\{\{/.test(reply.body)
        ? (await api.post<{ body: string }>(`/whatsapp/conversations/${id}/fill`, { body: reply.body })).body
        : reply.body,
    onSuccess: (body, { reply, at, before }) => {
      // O texto mudou enquanto os dados chegavam: não escreve por cima do que a pessoa digitou.
      if (latest.current !== before) return;
      const gap = missingVariables(body)[0];
      const from = at.start + (gap ? body.indexOf(gap) : body.length);
      edit({ from: at.start, to: at.end, insert: body, select: [from, from + (gap?.length ?? 0)] });
      input.current?.focus();
      if (reply.attachment) setWithFile(reply);
    },
    onError: (error) => void toast.error(error),
  });
  const choose = (reply: QuickReply, at: Selection) => {
    if (insert.isPending) return;
    insert.mutate({ reply, at, before: text });
    setSlash(null);
  };

  const suggest = useMutation({
    mutationFn: (_before: string) =>
      api.post<{ text: string }>(`/whatsapp/conversations/${id}/suggest`, undefined, { timeout: 0 }),
    onSuccess: ({ text: suggested }, before) => {
      const use = (value: string) => place(value, { start: value.length, end: value.length });
      // A pessoa escreveu enquanto a sugestão era gerada: o texto dela fica, e a sugestão espera a escolha.
      if (latest.current !== before) {
        toast.info('A sugestão ficou pronta. Seu texto foi mantido.', {
          action: { label: 'Usar a sugestão', onPress: () => use(suggested) },
        });
        return;
      }
      use(suggested);
      input.current?.focus();
      if (before.trim())
        toast.info('A sugestão entrou no lugar do seu texto.', {
          action: { label: 'Desfazer', onPress: () => use(before) },
        });
    },
    onError: (error) => void toast.error(error),
  });

  const canSend =
    hasContent &&
    !insert.isPending &&
    !suggest.isPending &&
    !missing.length &&
    length <= limit &&
    text.trim() !== '/';
  const submit = () => {
    if (!canSend) return;
    haptics.tap();
    const body = text.trim();
    const quoted = replyTo && quoteOf(replyTo);
    if (withFile)
      void send(
        client,
        id,
        { kind: 'text', body, quickReplyId: withFile.id, attachmentName: withFile.attachment?.name },
        quoted,
      );
    // Um arquivo por mensagem, como no aplicativo: o texto acompanha o primeiro, que é o da resposta rápida, se houver.
    documents.forEach((document, index) => {
      const first = index === 0 && !withFile;
      void send(
        client,
        id,
        {
          kind: 'document',
          body: first ? body : '',
          documentId: document.id,
          name: documentFileName(document) ?? document.description,
          size: document.sizeBytes,
        },
        first ? quoted : null,
      );
    });
    files.forEach((file, index) => {
      const first = index === 0 && !withFile && !documents.length;
      void send(client, id, { kind: 'file', body: first ? body : '', file }, first ? quoted : null);
    });
    if (!withFile && !attached) void send(client, id, { kind: 'text', body }, quoted);
    setText('');
    setSelection({ start: 0, end: 0 });
    setFiles([]);
    setDocuments([]);
    setWithFile(null);
    setSlash(null);
    onReplyDone();
  };

  const attachments: AttachAction[] = [
    { label: 'Fotos e vídeos', short: 'Fotos', icon: 'image', onPress: gallery },
    { label: 'Câmera', icon: 'camera', onPress: camera },
    { label: 'Arquivo', icon: 'paperclip', onPress: () => void add(() => pickDocuments()) },
    { label: 'Documento do Orvya', icon: 'folder', onPress: () => setPicking(true) },
    { label: 'Respostas rápidas', icon: 'bolt', divided: true, onPress: () => setManaging(true) },
    {
      label: 'Enviar modelo',
      short: 'Modelo',
      icon: 'file-alt',
      hidden: !onTemplate,
      onPress: () => onTemplate?.(),
    },
    {
      label: 'Sugerir resposta',
      icon: 'assistant',
      hidden: !canSuggest,
      disabled: suggest.isPending,
      onPress: () => suggest.mutate(text),
    },
  ];
  const options = slash ? matchReplies(replies.data ?? [], slash.query) : [];
  const selected = selection.end > selection.start && selection.end <= text.length;
  const problem = missing.length
    ? `Complete antes de enviar: ${missing.map(variableLabel).join(', ')}.`
    : length > limit
      ? `O texto tem ${length.toLocaleString('pt-BR')} caracteres; o limite é ${limit.toLocaleString('pt-BR')}.`
      : null;

  const field = (
    <TextInput
      ref={input}
      multiline
      value={text}
      onChangeText={onChangeText}
      onSelectionChange={({ nativeEvent }) => setSelection(nativeEvent.selection)}
      onFocus={() => ANDROID && setEmojis(false)}
      // O do WhatsApp do iPhone não tem dica escrita; o leitor de tela continua dizendo o nome do campo.
      placeholder={ANDROID ? 'Mensagem' : undefined}
      placeholderTextColor={colors.muted}
      selectionColor={colors.link}
      maxFontSizeMultiplier={1.4}
      accessibilityLabel="Mensagem"
      accessibilityHint="Digite / para usar uma resposta rápida"
      style={[styles.input, { maxHeight: Math.min(150, window.height * 0.2) }]}
    />
  );
  const suggestion = canSuggest && !hasContent && (
    <IconButton
      small
      variant="plain"
      icon="assistant"
      label="Sugerir resposta"
      loading={suggest.isPending}
      onPress={() => suggest.mutate(text)}
    />
  );
  /** O que fica acima do texto, dentro do campo: a mensagem respondida e os arquivos. */
  const above = (
    <>
      {replyTo && (
        <View style={styles.above}>
          <View style={styles.quoted}>
            <Quote quoted={quoteOf(replyTo)} contactName={conversation.name} />
          </View>
          <IconButton small variant="plain" icon="times" label="Cancelar resposta" onPress={onReplyDone} />
        </View>
      )}
      {(attached > 0 || withFile) && (
        <Tray
          files={files}
          documents={documents}
          reply={withFile}
          onFile={(file) => setFiles(files.filter((other) => other !== file))}
          onDocument={(document) => setDocuments(documents.filter(({ id: other }) => other !== document.id))}
          onReply={() => setWithFile(null)}
        />
      )}
    </>
  );

  return (
    <View onLayout={({ nativeEvent }: LayoutChangeEvent) => setWidth(nativeEvent.layout.width)}>
      {slash && (
        <ReplyList
          query={slash.query}
          options={options}
          empty={!replies.data?.length}
          maxHeight={window.height * 0.26}
          onChoose={(reply) => choose(reply, slash)}
          onCreate={(shortcut) => setReplyDraft({ shortcut })}
          onManage={() => setManaging(true)}
          onClose={() => {
            dismissed.current = slash.start;
            setSlash(null);
          }}
        />
      )}
      {selected && !slash && (
        <FormatBar
          marks={activeStyles(text, selection.start, selection.end)}
          block={activeBlock(text, selection.start, selection.end)}
          onStyle={(style) => edit(toggleStyle(text, selection.start, selection.end, style))}
          onBlock={(kind) => edit(toggleBlock(text, selection.start, selection.end, kind))}
        />
      )}
      {!!problem && (
        <Text variant="small" tone="danger" accessibilityLiveRegion="polite" style={styles.problem}>
          {problem}
        </Text>
      )}
      {!ANDROID && handsFree && <VoicePanel voice={voice} />}
      {/* Recolhida, e não desmontada, durante a gravação: o campo guarda o foco e o teclado. */}
      <View style={[styles.row, !ANDROID && handsFree && styles.folded]}>
        <View style={styles.left}>
          <View
            accessibilityElementsHidden={recording}
            importantForAccessibility={recording ? 'no-hide-descendants' : 'auto'}
            style={[styles.fields, !ANDROID && recording && styles.folded]}
          >
            {ANDROID ? (
              <Glass style={styles.box}>
                {above}
                <View style={styles.line}>
                  <IconButton
                    variant="plain"
                    icon={emojis ? 'keyboard' : 'smile'}
                    label={emojis ? 'Voltar ao teclado' : 'Emojis'}
                    onPress={() => {
                      if (emojis) return input.current?.focus();
                      Keyboard.dismiss();
                      setEmojis(true);
                    }}
                  />
                  {field}
                  {suggestion}
                  <IconButton
                    icon="paperclip"
                    variant="plain"
                    label="Anexar"
                    menu={{ actions: attachments }}
                  />
                  {!hasContent && (
                    <IconButton icon="camera" variant="plain" label="Câmera" onPress={camera} />
                  )}
                </View>
              </Glass>
            ) : (
              <>
                <LiquidGlass style={styles.round}>
                  <IconButton
                    icon="plus"
                    label="Anexar e mais opções"
                    onPress={() => {
                      Keyboard.dismiss();
                      setAttaching(true);
                    }}
                    onLongPress={gallery}
                  />
                </LiquidGlass>
                <LiquidGlass still style={styles.box}>
                  {above}
                  <View style={styles.line}>
                    {field}
                    <IconButton
                      icon="sticker"
                      label={suggest.isPending ? 'Preparando a sugestão' : 'Emojis'}
                      loading={suggest.isPending}
                      onPress={() => {
                        typing.current = Keyboard.isVisible();
                        Keyboard.dismiss();
                        setEmojis(true);
                      }}
                    />
                  </View>
                </LiquidGlass>
                {!hasContent && (
                  <LiquidGlass style={styles.round}>
                    <IconButton icon="camera" label="Câmera" onPress={camera} />
                  </LiquidGlass>
                )}
              </>
            )}
          </View>
          <VoiceBar voice={voice} drag={drag} />
        </View>
        {handsFree ? (
          ANDROID && <SendButton label="Enviar mensagem de voz" onPress={() => void voice.send()} />
        ) : hasContent ? (
          <SendButton busy={insert.isPending} disabled={!canSend} onPress={submit} />
        ) : (
          <MicButton voice={voice} drag={drag} disabled={insert.isPending || suggest.isPending} />
        )}
      </View>
      {ANDROID ? (
        emojis && (
          <View style={styles.emojis}>
            <EmojiGrid room={width - space.lg * 2} onPick={insertAtCaret} />
          </View>
        )
      ) : (
        <>
          <AttachSheet open={attaching} onClose={() => setAttaching(false)} actions={attachments} />
          <EmojiSheet
            open={emojis}
            title="Emojis"
            onClose={() => setEmojis(false)}
            onClosed={() => typing.current && input.current?.focus()}
            onPick={(emoji) => {
              typing.current = true;
              insertAtCaret(emoji);
            }}
          />
        </>
      )}
      <DocumentPicker
        open={picking}
        onClose={() => setPicking(false)}
        onPick={addDocuments}
        excludeIds={documents.map((document) => document.id)}
      />
      <QuickRepliesSheet
        open={managing}
        onClose={() => setManaging(false)}
        onUse={(reply) => choose(reply, slash ?? selection)}
      />
      <QuickReplyForm draft={draft} onClose={() => setReplyDraft(null)} />
    </View>
  );
}

/** Formatação do trecho selecionado, nos sinais do WhatsApp. */
function FormatBar({
  marks: active,
  block,
  onStyle,
  onBlock,
}: {
  marks: Mark[];
  block: BlockStyle | null;
  onStyle: (style: Mark) => void;
  onBlock: (kind: BlockStyle) => void;
}) {
  const button = (icon: IconName, label: string, selected: boolean, onPress: () => void) => (
    <IconButton
      key={label}
      small
      icon={icon}
      label={label}
      selected={selected}
      onPress={onPress}
      style={selected && styles.formatOn}
    />
  );
  const buttons = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      contentContainerStyle={styles.formats}
    >
      {MARKS.map(({ style, icon, label }) =>
        button(icon, label, active.includes(style), () => onStyle(style)),
      )}
      {BLOCKS.map(({ kind, icon, label }) => button(icon, label, block === kind, () => onBlock(kind)))}
    </ScrollView>
  );
  if (ANDROID) return buttons;
  return (
    <LiquidGlass still style={styles.formatPill}>
      {buttons}
    </LiquidGlass>
  );
}

/** Respostas rápidas que combinam com o que vem depois da barra. */
function ReplyList({
  query,
  options,
  empty,
  maxHeight,
  onChoose,
  onCreate,
  onManage,
  onClose,
}: {
  query: string;
  options: QuickReply[];
  /** O escritório ainda não tem nenhuma. */
  empty: boolean;
  maxHeight: number;
  onChoose: (reply: QuickReply) => void;
  onCreate: (shortcut: string) => void;
  onManage: () => void;
  onClose: () => void;
}) {
  return (
    <ListBox style={styles.list}>
      <View style={styles.listHead}>
        <Text variant="smallStrong" tone="muted" accessibilityRole="header" style={styles.fill}>
          Respostas rápidas
        </Text>
        <Button title="Gerenciar" size="sm" variant="neutral" onPress={onManage} />
        <IconButton icon="times" label="Fechar a lista" small onPress={onClose} />
      </View>
      <ScrollView style={{ maxHeight }} keyboardShouldPersistTaps="always">
        {options.map((reply, index) => (
          <Row
            key={reply.id}
            last={index === options.length - 1}
            onPress={() => onChoose(reply)}
            trailing={
              reply.attachment && (
                <Icon name="paperclip" size="small" color={colors.muted} label="Com anexo" />
              )
            }
          >
            <Text variant="strong" numberOfLines={1}>
              {replyName(reply)}
            </Text>
            <RowText muted>{reply.body || (reply.attachment?.name ?? '')}</RowText>
          </Row>
        ))}
        {!options.length && (
          <View style={styles.none}>
            <Text tone="muted">
              {empty
                ? 'Nenhuma resposta rápida ainda. Crie a primeira e use com a barra.'
                : `Nenhuma resposta rápida com “${query}”.`}
            </Text>
            <Button
              title={query ? `Criar /${query}` : 'Nova resposta rápida'}
              icon="plus"
              size="sm"
              variant="neutral"
              hug
              onPress={() => onCreate(query)}
            />
          </View>
        )}
      </ScrollView>
    </ListBox>
  );
}

/** O que vai junto do texto. */
function Tray({
  files,
  documents,
  reply,
  onFile,
  onDocument,
  onReply,
}: {
  files: PickedFile[];
  documents: PickedDocument[];
  reply: QuickReply | null;
  onFile: (file: PickedFile) => void;
  onDocument: (document: PickedDocument) => void;
  onReply: () => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
      contentContainerStyle={styles.tray}
    >
      {reply?.attachment && <Attached name={reply.attachment.name} onRemove={onReply} />}
      {documents.map((document) => (
        <Attached
          key={document.id}
          name={documentFileName(document) ?? document.description}
          onRemove={() => onDocument(document)}
        />
      ))}
      {files.map((file) => (
        <Attached key={file.uri} name={file.name} file={file} onRemove={() => onFile(file)} />
      ))}
    </ScrollView>
  );
}

function Attached({ name, file, onRemove }: { name: string; file?: PickedFile; onRemove: () => void }) {
  const picture = file?.mime.startsWith('image/');
  const video = file?.mime.startsWith('video/');
  return (
    <View style={styles.attached}>
      {picture ? (
        <Image
          source={file!.uri}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory"
          accessibilityLabel={name}
        />
      ) : video ? (
        <View accessible accessibilityLabel={name} style={styles.attachedVideo}>
          <PlayMark side={28} />
        </View>
      ) : (
        <View style={styles.attachedFile}>
          <Icon name="paperclip" size="small" color={colors.muted} />
          <Text variant="tiny" numberOfLines={2} align="center">
            {name}
          </Text>
        </View>
      )}
      <View style={styles.remove}>
        <IconButton
          small
          icon="times"
          label={`Tirar ${name}`}
          onPress={onRemove}
          style={styles.removeButton}
        />
      </View>
    </View>
  );
}

const THUMB = 76;
const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: ANDROID ? space.sm : 6 },
  left: { flex: 1, minWidth: 0, minHeight: MIC, justifyContent: 'flex-end' },
  fields: { flexDirection: 'row', alignItems: 'flex-end', gap: ANDROID ? space.xs : 6 },
  folded: { height: 0, overflow: 'hidden' },
  round: { width: MIC, height: MIC, borderRadius: MIC / 2 },
  box: {
    flex: 1,
    minWidth: 0,
    minHeight: MIC,
    borderRadius: MIC / 2,
    borderCurve: 'continuous',
    justifyContent: 'flex-end',
  },
  line: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    minHeight: MIC,
    ...(ANDROID && { paddingHorizontal: space.xs, paddingVertical: (MIC - size.control) / 2 }),
  },
  input: {
    ...typography.input,
    flex: 1,
    color: colors.text,
    paddingLeft: ANDROID ? space.sm : space.lg,
    paddingRight: ANDROID ? space.sm : 0,
    paddingVertical: ((ANDROID ? size.control : MIC) - typography.input.lineHeight) / 2,
  },
  above: { flexDirection: 'row', alignItems: 'center', padding: space.sm, paddingBottom: 0, gap: space.xs },
  // O canto acompanha o da caixa, por dentro.
  quoted: { flex: 1, minWidth: 0, overflow: 'hidden', borderRadius: MIC / 2 - space.sm },
  // No iPhone, o que não é botão nem campo tem fundo próprio: a caixa flutua, e atrás dela passam as mensagens.
  problem: ANDROID
    ? { paddingHorizontal: space.sm, paddingBottom: space.sm }
    : {
        ...floatingShadow,
        alignSelf: 'center',
        marginBottom: space.sm,
        paddingHorizontal: space.md,
        paddingVertical: space.xs + 2,
        overflow: 'hidden',
        borderRadius: radius.control,
        backgroundColor: colors.raised,
      },
  formats: ANDROID ? { gap: space.xs, paddingBottom: space.sm } : { gap: space.xs, padding: 6 },
  formatPill: {
    alignSelf: 'flex-start',
    maxWidth: '100%',
    marginBottom: space.sm,
    borderRadius: (size.small + 12) / 2,
  },
  formatOn: { backgroundColor: colors.primary100 },
  emojis: { height: EMOJI_HEIGHT, marginHorizontal: -space.md, paddingTop: space.sm },
  list: {
    ...(!ANDROID && { ...floatingShadow, paddingTop: space.sm }),
    marginBottom: space.sm,
    overflow: 'hidden',
    borderRadius: radius.card,
    borderCurve: 'continuous',
  },
  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingLeft: ANDROID ? space.sm : space.lg,
    paddingRight: space.sm,
    paddingBottom: space.xs,
  },
  none: { gap: space.md, padding: space.lg },
  tray: { gap: space.sm, padding: space.sm, paddingBottom: 0 },
  attached: {
    width: THUMB,
    height: THUMB,
    overflow: 'hidden',
    borderRadius: radius.control,
    borderCurve: 'continuous',
    backgroundColor: colors.neutral,
  },
  attachedVideo: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.gray },
  attachedFile: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.xs, padding: space.xs },
  remove: { position: 'absolute', top: 0, right: 0 },
  // Sobre a miniatura, o ícone sozinho não se lê.
  removeButton: { backgroundColor: alpha(colors.raised, 0.86) },
});
