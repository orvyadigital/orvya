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
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { IconButton } from '@/components/Button';
import type { TextInputRef } from '@/components/Field';
import { Glyph, Icon, type IconName } from '@/components/Icon';
import { PressScale } from '@/components/PressScale';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { haptics } from '@/lib/haptics';
import { colors, hairline, radius, space, typography } from '@/theme';
import { useQuickReplies } from './api';
import type { AttachAction, AttachPanelState } from './AttachPanel';
import { getDraft, getDraftReply, setDraft, watchDraft } from './drafts';
import { EmojiSheet } from './EmojiPanel';
import { mentionables, useGroup } from './groups';
import { MentionList } from './MentionList';
import { findMention, matchMentions, mentionsIn, type Mention } from './mentions';
import { send } from './outbox';
import { QuickReplyForm, type ReplyDraft } from './QuickReplies';
import { Quote, quoteOf } from './Quote';
import { ReplyList } from './ReplyList';
import { MAX_CAPTION, type Stage } from './useStage';
import { applyEdit, caretAfter, continueList, type Selection } from './textInput';
import type { ConversationDetail, Message, QuickReply } from './types';
import { useVoice } from './useVoice';
import { isHandsFree, MIC, MicButton, SendButton, useVoiceDrag, VoiceBar, VoicePanel } from './VoiceBar';

const ANDROID = Platform.OS === 'android';
const MAX_TEXT = 4096;
/** Altura do campo com uma linha. */
const FIELD = 30;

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

const ENTER_MS = 600;

/**
 * Caixa da conversa, como a do WhatsApp Business nos dois sistemas: o "+" solto à esquerda, o campo em pílula no meio e, fora
 * dele, a câmera e o microfone redondo. Com texto, a câmera sai e o microfone vira o enviar. O "+" troca o teclado pelo painel
 * (AttachPanel.tsx), onde está tudo o mais que se faz daqui. As fotos e os arquivos escolhidos vão para a conferência
 * (SendStage.tsx), que cobre a conversa.
 */
export function Composer({
  conversation,
  replyTo,
  onReplyDone,
  canSuggest,
  onTemplate,
  stage,
  panel,
  writing,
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
  /** O painel do "+", que sobe a caixa e as mensagens. */
  panel: AttachPanelState;
  /** Quem acabou de começar a conversa já quer escrever: o teclado sobe sozinho. */
  writing?: boolean;
}) {
  const { id, group } = conversation;
  const client = useQueryClient();
  const toast = useToast();
  const window = useWindowDimensions();
  const input = useRef<TextInputRef>(null);
  const [text, setText] = useState(() => getDraft(id));
  const [selection, setSelection] = useState<Selection>({ start: text.length, end: text.length });
  const [slash, setSlash] = useState<Slash | null>(null);
  /** A @ que está sendo escrita, num grupo. */
  const [tag, setTag] = useState<(Selection & { query: string }) | null>(null);
  /** Resposta rápida com anexo escolhida: o arquivo sai do cadastro, com o texto da caixa junto. */
  const [withFile, setWithFile] = useState(() => getDraftReply(id));
  const [emojis, setEmojis] = useState(false);
  const [draft, setReplyDraft] = useState<ReplyDraft | null>(null);
  const drag = useVoiceDrag();
  const replies = useQuickReplies();
  // Os membros só são buscados quando alguém é marcado.
  const members = useGroup(id, !!group && !group.left && text.includes('@'));
  const people = mentionables(members.data?.participants ?? []);
  /** Depois da folha de emojis, o teclado só volta para quem escolheu um. */
  const typing = useRef(false);
  /** O texto de agora, para quem responde depois de uma espera. */
  const latest = useRef(text);
  useEffect(() => {
    latest.current = text;
    setDraft(id, text, withFile);
  }, [id, text, withFile]);
  // O rascunho mudou em outra tela: um texto deixado pronto ou a mesma conversa, aberta de novo por cima desta.
  useEffect(
    () =>
      watchDraft(id, (next) => {
        setWithFile(getDraftReply(id));
        if (next === latest.current) return;
        // Vale já para a mudança seguinte, que pode chegar antes de esta tela se redesenhar.
        latest.current = next;
        setText(next);
        setSelection({ start: next.length, end: next.length });
        setSlash(null);
        setTag(null);
      }),
    [id],
  );

  const voice = useVoice({
    onSend: ({ file, sound }) => {
      void send(
        client,
        id,
        { kind: 'voice', file, seconds: Math.round(sound.seconds ?? 0), bars: sound.bars },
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

  useEffect(() => {
    if (!writing) return;
    // Só depois que a tela entrou: antes, o iPhone interromperia a animação dela.
    const entered = setTimeout(() => input.current?.focus(), ENTER_MS);
    return () => clearTimeout(entered);
  }, [writing]);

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
    setSlash(findSlash(value, caret));
    setTag(group ? findMention(value, caret) : null);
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

  /** "Respostas rápidas" no painel do "+": escreve a barra, que abre a lista. */
  const startSlash = () => {
    const before = text.slice(0, selection.start);
    const bar = /\S$/.test(before) ? ' /' : '/';
    const caret = before.length + bar.length;
    const next = before + bar + text.slice(selection.end);
    place(next, { start: caret, end: caret });
    setTag(null);
    setSlash(findSlash(next, caret));
    input.current?.focus();
  };

  const mention = ({ name }: Mention) => {
    if (tag) edit({ from: tag.start, to: tag.end, insert: `@${name} ` });
    setTag(null);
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
    else {
      const mentions = group ? mentionsIn(body, people) : [];
      void send(client, id, { kind: 'text', body, ...(mentions.length > 0 && { mentions }) }, quoted);
    }
    setText('');
    setSelection({ start: 0, end: 0 });
    setWithFile(null);
    setSlash(null);
    setTag(null);
    onReplyDone();
  };

  const attachments: AttachAction[] = [
    {
      label: 'Fotos e vídeos',
      short: 'Fotos',
      icon: 'photos-full',
      tint: colors.link,
      onPress: stage.gallery,
    },
    { label: 'Câmera', icon: 'kind-image', tint: colors.muted, onPress: stage.camera },
    { label: 'Arquivo', icon: 'kind-document', tint: colors.primaryText, onPress: stage.files },
    { label: 'Documento do Orvya', icon: 'folder-full', tint: colors.muted, onPress: stage.browse },
    {
      label: 'Emojis',
      icon: 'smile-full',
      tint: colors.attention,
      onPress: () => {
        typing.current = false;
        setEmojis(true);
      },
    },
    {
      label: 'Respostas rápidas',
      icon: 'bolt-full',
      tint: colors.attention,
      onPress: startSlash,
    },
    {
      label: 'Enviar modelo',
      short: 'Modelo',
      icon: 'template-full',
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
  const taggable = tag ? matchMentions(people, tag.query) : [];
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
      onFocus={panel.swap}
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
  /** O anexo da resposta rápida escolhida, que vai junto do texto. */
  const attachment = withFile?.attachment && (
    <Attached name={withFile.attachment.name} onRemove={() => setWithFile(null)} />
  );

  return (
    <View>
      {/* A mensagem respondida fica por fora do campo, numa faixa da largura da tela. */}
      {replyTo && (
        <View style={styles.replying}>
          <Quote strip quoted={quoteOf(replyTo)} contactName={conversation.name} />
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Cancelar resposta"
            hitSlop={10}
            onPress={onReplyDone}
            style={styles.cancel}
          >
            <Glyph name="times" size={14} color={colors.muted} />
          </PressScale>
        </View>
      )}
      {slash && (
        <ReplyList
          query={slash.query}
          options={options}
          empty={!replies.data?.length}
          maxHeight={window.height * 0.33}
          onChoose={(reply) => choose(reply, slash)}
          onCreate={(shortcut) => setReplyDraft({ shortcut })}
        />
      )}
      {!slash && taggable.length > 0 && (
        <MentionList people={taggable} maxHeight={window.height * 0.26} onChoose={mention} />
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
      {handsFree && <VoicePanel voice={voice} />}
      {/* Recolhida, e não desmontada, durante a gravação: o campo guarda o foco e o teclado. */}
      <View style={[styles.row, handsFree && styles.folded]}>
        <View style={styles.left}>
          <View
            accessibilityElementsHidden={recording}
            importantForAccessibility={recording ? 'no-hide-descendants' : 'auto'}
            style={[styles.fields, recording && styles.folded]}
          >
            <Loose
              label={panel.open ? 'Voltar ao teclado' : 'Anexar e mais opções'}
              onPress={() => (panel.open ? input.current?.focus() : panel.show(attachments))}
              onLongPress={stage.gallery}
            >
              <Glyph
                name={panel.open ? 'keyboard' : 'plus'}
                size={panel.open ? 26 : 30}
                color={colors.action}
              />
            </Loose>
            <View style={styles.box}>
              {attachment}
              <View style={styles.line}>
                {field}
                {suggest.isPending && (
                  <ActivityIndicator
                    size="small"
                    color={colors.muted}
                    accessibilityLabel="Preparando a sugestão"
                    style={styles.busy}
                  />
                )}
              </View>
            </View>
            {!hasContent && (
              <Loose label="Câmera" onPress={stage.camera}>
                <Glyph name="shoot" size={28} color={colors.action} />
              </Loose>
            )}
          </View>
          <VoiceBar voice={voice} drag={drag} />
        </View>
        {!handsFree &&
          (hasContent ? (
            <SendButton small busy={insert.isPending} disabled={!canSend} onPress={submit} />
          ) : (
            <MicButton voice={voice} drag={drag} disabled={insert.isPending || suggest.isPending} />
          ))}
      </View>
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
      <QuickReplyForm draft={draft} onClose={() => setReplyDraft(null)} />
    </View>
  );
}

/** Botão solto da caixa, só com o desenho, na área de toque de um dedo. */
function Loose({
  label,
  onPress,
  onLongPress,
  children,
}: {
  label: string;
  onPress: () => void;
  onLongPress?: () => void;
  children: ReactNode;
}) {
  return (
    <PressScale
      to={0.88}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={onLongPress}
      style={styles.loose}
    >
      {children}
    </PressScale>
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
      variant="plain"
      icon={icon}
      label={label}
      selected={selected}
      onPress={onPress}
      style={selected && styles.formatOn}
    />
  );
  return (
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
  // Medidas do WhatsApp Business: a linha tem 48 pontos, e o campo, 30.
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, paddingHorizontal: 2, paddingVertical: 2 },
  left: { flex: 1, minWidth: 0, minHeight: MIC, justifyContent: 'flex-end' },
  fields: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  folded: { height: 0, overflow: 'hidden', paddingVertical: 0 },
  loose: { width: MIC, height: MIC, alignItems: 'center', justifyContent: 'center' },
  box: {
    flex: 1,
    minWidth: 0,
    minHeight: FIELD,
    marginVertical: (MIC - FIELD) / 2,
    marginRight: 2,
    overflow: 'hidden',
    borderRadius: FIELD / 2,
    borderCurve: 'continuous',
    borderWidth: hairline,
    borderColor: colors.border,
    backgroundColor: colors.raised,
  },
  line: { flexDirection: 'row', alignItems: 'flex-end' },
  input: {
    ...typography.input,
    flex: 1,
    color: colors.text,
    paddingHorizontal: space.md,
    paddingVertical: (FIELD - typography.input.lineHeight) / 2,
  },
  busy: { height: FIELD, paddingRight: space.sm },
  replying: { marginHorizontal: 7, marginTop: space.xs },
  cancel: {
    position: 'absolute',
    top: space.xs,
    right: space.xs,
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: colors.raised,
  },
  problem: { paddingHorizontal: space.lg, paddingVertical: space.xs },
  formats: { gap: space.xs, paddingHorizontal: space.md, paddingVertical: space.xs },
  formatOn: { backgroundColor: colors.primary100 },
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
