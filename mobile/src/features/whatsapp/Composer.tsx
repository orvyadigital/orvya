import {
  activeBlock,
  activeStyles,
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
import { IconButton } from '@/components/Button';
import type { TextInputRef } from '@/components/Field';
import { Glass, LiquidGlass } from '@/components/Glass';
import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { haptics } from '@/lib/haptics';
import { useBackClose } from '@/lib/useBackClose';
import { colors, floatingShadow, radius, size, space, typography } from '@/theme';
import { useQuickReplies } from './api';
import { AttachSheet, type AttachAction } from './AttachSheet';
import { getDraft, setDraft } from './drafts';
import { EmojiGrid, EmojiSheet } from './EmojiPanel';
import { send } from './outbox';
import { QuickRepliesSheet, QuickReplyForm, type ReplyDraft } from './QuickReplies';
import { Quote, quoteOf } from './Quote';
import { ReplyList } from './ReplyList';
import { MAX_CAPTION, type Stage } from './useStage';
import { applyEdit, caretAfter, continueList, type Selection } from './textInput';
import type { ConversationDetail, Message, QuickReply } from './types';
import { useVoice } from './useVoice';
import { isHandsFree, MIC, MicButton, SendButton, useVoiceDrag, VoiceBar, VoicePanel } from './VoiceBar';

const ANDROID = Platform.OS === 'android';
const MAX_TEXT = 4096;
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

/**
 * Caixa da conversa. No iPhone, tudo flutua em vidro sobre as mensagens: o "+" à esquerda, o campo no meio, com o adesivo que
 * abre os emojis, e a câmera e o microfone à direita. No Android, tudo dentro da pílula, com os emojis à esquerda, e o botão
 * redondo fora dela: como em cada WhatsApp. Com texto, a câmera sai e o microfone vira o enviar. As fotos e os arquivos
 * escolhidos aqui vão para a conferência (SendStage.tsx), que cobre a conversa.
 */
export function Composer({
  conversation,
  replyTo,
  onReplyDone,
  canSuggest,
  onTemplate,
  stage,
}: {
  conversation: ConversationDetail;
  replyTo: Message | null;
  onReplyDone: () => void;
  /** Sugerir resposta: só com o Orvya IA ligado neste número. */
  canSuggest: boolean;
  /** Ausente no número por QR Code, que não envia modelos. */
  onTemplate?: () => void;
  /** Escolhe os arquivos que vão para a conferência. */
  stage: Stage;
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
  /** Resposta rápida com anexo escolhida: o arquivo sai do cadastro, com o texto da caixa junto. */
  const [withFile, setWithFile] = useState<QuickReply | null>(null);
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

  const missing = missingVariables(text);
  const limit = withFile ? MAX_CAPTION : MAX_TEXT;
  const length = text.trim().length;
  const hasContent = length > 0 || !!withFile;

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
      const fill = (value: string) => place(value, { start: value.length, end: value.length });
      // A pessoa escreveu enquanto a sugestão era gerada: o texto dela fica, e a sugestão espera a escolha.
      if (latest.current !== before) {
        toast.info('A sugestão ficou pronta. Seu texto foi mantido.', {
          action: { label: 'Usar a sugestão', onPress: () => fill(suggested) },
        });
        return;
      }
      fill(suggested);
      input.current?.focus();
      if (before.trim())
        toast.info('A sugestão entrou no lugar do seu texto.', {
          action: { label: 'Desfazer', onPress: () => fill(before) },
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
    else void send(client, id, { kind: 'text', body }, quoted);
    setText('');
    setSelection({ start: 0, end: 0 });
    setWithFile(null);
    setSlash(null);
    onReplyDone();
  };

  const attachments: AttachAction[] = [
    { label: 'Fotos e vídeos', short: 'Fotos', icon: 'image', tint: colors.link, onPress: stage.gallery },
    { label: 'Câmera', icon: 'camera', tint: colors.muted, onPress: stage.camera },
    { label: 'Arquivo', icon: 'file-alt', tint: colors.primaryText, onPress: stage.files },
    { label: 'Documento do Orvya', icon: 'folder', tint: colors.muted, onPress: stage.browse },
    {
      label: 'Respostas rápidas',
      icon: 'bolt',
      tint: colors.attention,
      divided: true,
      onPress: () => setManaging(true),
    },
    {
      label: 'Enviar modelo',
      short: 'Modelo',
      icon: 'message-dots',
      tint: colors.done,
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
  const quoted = replyTo && (
    <View style={styles.above}>
      <View style={styles.quoted}>
        <Quote bare={!ANDROID} quoted={quoteOf(replyTo)} contactName={conversation.name} />
      </View>
      <IconButton small variant="plain" icon="times" label="Cancelar resposta" onPress={onReplyDone} />
    </View>
  );
  /** O anexo da resposta rápida escolhida, que vai junto do texto. */
  const attachment = withFile?.attachment && (
    <Attached name={withFile.attachment.name} onRemove={() => setWithFile(null)} />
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
      {/* No iPhone, a mensagem respondida fica por fora do campo, numa faixa da largura da tela, como no WhatsApp de lá. */}
      {!ANDROID && quoted && (
        <LiquidGlass still style={styles.replying}>
          {quoted}
        </LiquidGlass>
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
                {quoted}
                {attachment}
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
                    <IconButton icon="camera" variant="plain" label="Câmera" onPress={stage.camera} />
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
                    onLongPress={stage.gallery}
                  />
                </LiquidGlass>
                <LiquidGlass still style={styles.box}>
                  {attachment}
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
                    <IconButton icon="camera" label="Câmera" onPress={stage.camera} />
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

/** Arquivo que vai junto do texto. */
function Attached({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <View style={styles.attached}>
      <Icon name="paperclip" size="small" color={colors.muted} />
      <Text variant="small" numberOfLines={1} style={styles.fill}>
        {name}
      </Text>
      <IconButton small variant="plain" icon="times" label={`Tirar ${name}`} onPress={onRemove} />
    </View>
  );
}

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
  above: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.xs,
    padding: space.sm,
    paddingBottom: ANDROID ? 0 : space.sm,
  },
  replying: {
    marginBottom: 6,
    overflow: 'hidden',
    borderRadius: MIC / 2,
    borderCurve: 'continuous',
  },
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
  attached: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    margin: space.sm,
    marginBottom: 0,
    paddingLeft: space.md,
    borderRadius: radius.control,
    borderCurve: 'continuous',
    backgroundColor: colors.neutral,
  },
});
