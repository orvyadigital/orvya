import { canForward, closingSoon, windowOpen } from '@orvya/shared/whatsapp';
import { useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { router, Stack, useIsFocused, useLocalSearchParams, type Href } from 'expo-router';
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import { AppState, Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button } from '@/components/Button';
import { headerIcons } from '@/components/Header';
import type { MenuAction } from '@/components/Menu';
import { Fade } from '@/components/Screen';
import { Banner, EmptyState, ErrorState } from '@/components/States';
import { Page, useBackdrop } from '@/components/Surface';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { useDockSpace, useKeyboardGap } from '@/features/assistente/useKeyboardGap';
import { iphone } from '@/features/notificacoes/iphone';
import { api, ApiError } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { COPY_SHOWN_BY_SYSTEM } from '@/lib/device';
import { shareFile } from '@/lib/files';
import { goBack } from '@/lib/navigation';
import { useBackClose } from '@/lib/useBackClose';
import { column, size, space } from '@/theme';
import {
  changeConversation,
  isImporting,
  knownConversation,
  refreshConversations,
  useConversation,
  useMessagesOf,
  useWhatsAppSummary,
} from './api';
import { Composer } from './Composer';
import { ContactAvatar } from './ContactAvatar';
import { EmojiSheet } from './EmojiPanel';
import { ForwardSheet, MAX_FORWARD } from './ForwardSheet';
import { blockedReason } from './labels';
import { isSound, mediaRequest, soundQuery } from './media';
import { MediaViewer } from './MediaViewer';
import { MessageBubble, PendingBubble } from './MessageBubble';
import { MessageFocus, type Rect } from './MessageFocus';
import { MessageRow } from './MessageRow';
import { dismiss, resend, useOutbox } from './outbox';
import { isTurn, newTurn, onPlaybackEnd, pause, play, stopPlayback } from './playback';
import { QuickReplyForm, type ReplyDraft } from './QuickReplies';
import { REACTION_BAR_HEIGHT, ReactionBar, useReact } from './Reactions';
import { isReactable, senderOf } from './status';
import { TemplateSheet } from './TemplateSheet';
import { Thread, type ThreadRef } from './Thread';
import { firstUnread, timeline, type Entry } from './timeline';
import type { ConversationDetail, Message, Summary } from './types';
import { useConversationActions } from './useConversationActions';
import { MIC } from './VoiceBar';

const ANDROID = Platform.OS === 'android';
/** Os avisos já deixam livre uma barra comum no fim da tela, menor que a caixa de mensagem. */
const TOAST_GAP = 56;
/** Quanto tempo a mensagem citada fica marcada depois de aparecer. */
const HIGHLIGHT_MS = 1600;

/** Uma conversa de WhatsApp: as mensagens e a caixa. O nome no alto abre os dados do contato. */
export function ConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const client = useQueryClient();
  const perms = usePerms();
  const summary = useWhatsAppSummary();
  const detail = useConversation(id);
  // O que a lista já mostrava abre a tela na hora; o segredo de justiça fica suposto até a API confirmar.
  const [known] = useState(() => knownConversation(client, id));
  const conversation: ConversationDetail | undefined =
    detail.data ?? (known && { ...known, matter: null, secrecy: true, suggestions: [] });
  const { refetch } = detail;
  const connectionId = detail.data?.connectionId;
  // O número saiu da lista: ou a pessoa deixou de atender, ou a caixa de entrada foi excluída com as conversas.
  const orphan =
    !!connectionId && !!summary.data && !summary.data.connections.some((one) => one.id === connectionId);
  useEffect(() => {
    if (orphan) void refetch();
  }, [orphan, refetch]);
  // A conversa que não existe mais não continua na tela com o que ficou guardado.
  const gone = detail.error instanceof ApiError && detail.error.status === 404;
  const error = !perms.feature('whatsapp')
    ? null
    : ((detail.data && !gone ? null : detail.error) ?? (summary.data ? null : summary.error));

  if (conversation && summary.data && !error)
    return (
      <Conversation key={id} conversation={conversation} loaded={!!detail.data} summary={summary.data} />
    );
  return (
    <Page>
      <Stack.Screen options={{ title: conversation?.name ?? 'Conversa' }} />
      {!perms.feature('whatsapp') ? (
        <EmptyState
          title="O WhatsApp não está disponível"
          description="Este recurso não faz parte do plano do escritório."
        />
      ) : error instanceof ApiError && error.status === 404 ? (
        <EmptyState
          title="Conversa não encontrada"
          description="Ela pode ter sido excluída ou ser de um número que você não atende."
          action={{ label: 'Ver conversas', onPress: () => router.replace('/conversas' as Href) }}
        />
      ) : error ? (
        <ErrorState
          error={error}
          onRetry={() => {
            void detail.refetch();
            void summary.refetch();
          }}
        />
      ) : null}
    </Page>
  );
}

function Conversation({
  conversation,
  loaded,
  summary,
}: {
  conversation: ConversationDetail;
  /** Os dados vieram da API, e não só da lista. */
  loaded: boolean;
  summary: Summary;
}) {
  const { id, name } = conversation;
  const client = useQueryClient();
  const toast = useToast();
  const perms = usePerms();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const dockSpace = useDockSpace();
  const keyboardGap = useKeyboardGap();
  const { query, messages } = useMessagesOf(id);
  const outbox = useOutbox(id);
  const react = useReact(id);
  const actions = useConversationActions(summary, goBack);
  const thread = useRef<ThreadRef>(null);
  const root = useRef<ComponentRef<typeof View>>(null);

  const [replyTo, setReplyTo] = useState<Message | null>(null);
  /** Mensagens escolhidas; `null` fora da seleção. */
  const [picked, setPicked] = useState<string[] | null>(null);
  /** Mensagem em destaque (iPhone) ou com as reações à mostra (Android). */
  const [focus, setFocus] = useState<{ id: string; rect: Rect } | null>(null);
  const [reacting, setReacting] = useState<string | null>(null);
  const [forwarding, setForwarding] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [templates, setTemplates] = useState(false);
  const [saving, setSaving] = useState<ReplyDraft | null>(null);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [dock, setDock] = useState(space.sm + MIC + dockSpace);

  const connection = summary.connections.find((one) => one.id === conversation.connectionId);
  const qr = connection?.mode === 'QR';
  const canWrite = !perms.readOnly && perms.can('records.create');
  const blocked = blockedReason(connection, canWrite, conversation.blocked);
  const open = windowOpen(conversation.windowEndsAt, now);
  const closing = open && !blocked ? closingSoon(conversation.windowEndsAt, now) : null;
  const canAnswer = open && !blocked;

  // A janela de 24 horas fecha com a conversa aberta na tela.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Lida só com a conversa à vista. Marcada como não lida: abrir tira a marca, e marcar com ela aberta vale até a próxima vez.
  const marked = useRef(conversation.markedUnread);
  const unread = conversation.unread > 0;
  const markRead = useEffectEvent(() => {
    if (AppState.currentState !== 'active' || (!unread && !marked.current)) return;
    marked.current = false;
    changeConversation(client, id, { unread: 0, markedUnread: false });
    void iphone.dismissLink(`/app/crm/conversas/${id}`);
    api
      .post(`/whatsapp/conversations/${id}/read`)
      .then(() => refreshConversations(client))
      // Sem internet, a próxima busca devolve a contagem certa.
      .catch(() => undefined);
  });
  useEffect(() => {
    if (!focused) return;
    markRead();
    const subscription = AppState.addEventListener('change', () => markRead());
    return () => subscription.remove();
  }, [focused, unread, conversation.lastMessageAt]);

  // A voz seguinte toca sozinha; sair da conversa para o som.
  const playNext = useEffectEvent((ended: string) => {
    const next = messages[messages.findIndex((message) => message.id === ended) + 1];
    if (!next || !isSound(next.type) || next.media?.status !== 'READY' || next.revoked) return;
    const mine = newTurn();
    client
      .fetchQuery(soundQuery(next))
      .then(({ uri }) => (isTurn(mine) ? play(next.id, uri, { mine }) : undefined))
      .catch(() => undefined);
  });
  useEffect(() => {
    if (!focused) return;
    const off = onPlaybackEnd((ended) => playNext(ended));
    return () => {
      off();
      stopPlayback();
    };
  }, [focused]);

  // Os avisos do app ficam acima da caixa, que ocupa o fim da tela.
  useEffect(
    () => (focused ? toast.raise(dock - insets.bottom - TOAST_GAP) : undefined),
    [focused, dock, insets.bottom, toast],
  );

  /** Quantas não lidas havia ao abrir: a marca fica no lugar enquanto a tela estiver aberta. */
  const [unreadAtOpen] = useState(conversation.unread);
  const [mark, setMark] = useState<{ id: string; count: number } | null>(null);
  const [placed, setPlaced] = useState(false);
  // Só com a lista em dia: na que ficou guardada, a contagem cairia sobre mensagens já lidas.
  if (!placed && messages.length && (!query.isFetching || query.isFetchedAfterMount)) {
    setPlaced(true);
    setMark(firstUnread(messages, unreadAtOpen));
  }
  const entries = useMemo(() => timeline(messages, outbox, mark), [messages, outbox, mark]);

  const selecting = picked !== null;
  const stop = () => {
    setPicked(null);
    setFocus(null);
  };
  useBackClose(selecting, stop);
  const toggle = (messageId: string) => {
    setFocus(null);
    if (!picked) return;
    if (picked.includes(messageId)) {
      const rest = picked.filter((other) => other !== messageId);
      // No Android, tirar a última encerra a seleção, como no WhatsApp de lá.
      return setPicked(rest.length || !ANDROID ? rest : null);
    }
    if (picked.length >= MAX_FORWARD)
      return void toast.warning(`Encaminhe até ${MAX_FORWARD} mensagens por vez.`);
    setPicked([...picked, messageId]);
  };
  // Na ordem da conversa, e não na dos toques.
  const chosen = messages.filter((message) => picked?.includes(message.id));
  const forwardable = chosen.filter(canForward);

  const copy = (message: Message) => {
    void Clipboard.setStringAsync(message.transcript ?? message.body ?? '');
    if (!COPY_SHOWN_BY_SYSTEM) toast.copied('Texto copiado.');
  };
  const reply = (message: Message) => {
    stop();
    setReplyTo(message);
  };
  const actionsOf = (message: Message): MenuAction[] => {
    const text = message.revoked ? null : (message.transcript ?? message.body);
    return [
      {
        label: 'Responder',
        icon: 'reply',
        hidden: !canAnswer || !isReactable(message),
        onPress: () => reply(message),
      },
      { label: 'Copiar texto', icon: 'copy', hidden: !text, onPress: () => copy(message) },
      {
        label: 'Encaminhar',
        icon: 'forward',
        hidden: !canWrite || !canForward(message),
        onPress: () => setPicked([message.id]),
      },
      {
        label: 'Compartilhar arquivo',
        icon: 'share-alt',
        hidden: message.revoked || message.media?.status !== 'READY',
        onPress: () =>
          void shareFile(mediaRequest(message)).catch((error: unknown) => void toast.error(error)),
      },
      {
        label: 'Salvar como resposta rápida',
        icon: 'bolt',
        hidden: !canWrite || message.direction !== 'OUT' || message.revoked || !message.body,
        onPress: () => setSaving({ body: message.body! }),
      },
    ];
  };
  const visibleOf = (message: Message) => actionsOf(message).filter(({ hidden }) => !hidden);
  const canReact = (message: Message) => canAnswer && isReactable(message);

  const hold = (message: Message, rect: Rect) => {
    if (!visibleOf(message).length && !canReact(message)) return;
    Keyboard.dismiss();
    if (ANDROID) setPicked([message.id]);
    // As reações do Android ficam dentro desta tela, que no tablet não começa no canto da janela.
    if (ANDROID && root.current)
      root.current.measureInWindow((left, top) =>
        setFocus({ id: message.id, rect: { ...rect, x: rect.x - left, y: rect.y - top } }),
      );
    else setFocus({ id: message.id, rect });
  };
  const showQuoted = async (messageId: string) => {
    if (!(await thread.current?.show(messageId))) {
      toast.info('A mensagem citada não está mais nesta conversa.');
      return;
    }
    setHighlighted(messageId);
    setTimeout(() => setHighlighted((current) => (current === messageId ? null : current)), HIGHLIGHT_MS);
  };

  const bubbleOf = (first: boolean) => ({
    conversationId: id,
    contact: conversation,
    contactName: name,
    first,
    transcription: summary.transcription && canWrite && !conversation.secrecy,
    onOpenMedia: ({ id: messageId }: Message) => {
      Keyboard.dismiss();
      // A voz não continua por baixo de um vídeo.
      pause();
      setViewing(messageId);
    },
    onOpenQuote: (messageId: string) => void showQuoted(messageId),
  });
  const renderEntry = (entry: Entry) =>
    entry.message ? (
      <MessageRow
        message={entry.message}
        bubble={bubbleOf(entry.first)}
        canReply={canReact(entry.message)}
        selecting={selecting}
        selected={!!picked?.includes(entry.message.id)}
        disabled={selecting && !ANDROID && !canForward(entry.message)}
        highlighted={highlighted === entry.message.id}
        actions={[
          ...actionsOf(entry.message),
          {
            label: 'Reagir',
            icon: 'smile',
            hidden: !canReact(entry.message),
            onPress: () => setReacting(entry.message.id),
          },
        ]}
        onReply={reply}
        onHold={hold}
        onToggle={toggle}
        onReactions={canReact(entry.message) ? ({ id: messageId }) => setReacting(messageId) : undefined}
      />
    ) : (
      <View style={styles.pending}>
        <PendingBubble
          item={entry.pending}
          first={entry.first}
          contactName={name}
          onRetry={() => resend(client, id, entry.pending)}
          onDismiss={() => dismiss(id, entry.pending.clientId)}
        />
      </View>
    );

  const inFocus = focus ? messages.find((message) => message.id === focus.id) : undefined;
  const gallery = messages.filter(
    ({ type, media, revoked }) =>
      (type === 'image' || type === 'video') && media?.status === 'READY' && !revoked,
  );
  const seeing = messages.find((message) => message.id === viewing);
  const importing = connection && isImporting(connection);
  const lonely = chosen.length === 1 ? chosen[0] : null;

  return (
    <Page tab>
      <Stack.Screen options={{ headerShown: false, title: name }} />
      <View ref={root} collapsable={false} style={styles.fill}>
        <Bar
          top={insets.top}
          left={headerIcons([
            selecting
              ? { icon: 'times', label: 'Cancelar seleção', onPress: stop }
              : { icon: 'back', label: 'Voltar', onPress: goBack },
          ])}
          right={
            selecting
              ? ANDROID &&
                headerIcons([
                  {
                    icon: 'reply',
                    label: 'Responder',
                    hidden: !lonely || !canReact(lonely),
                    onPress: () => lonely && reply(lonely),
                  },
                  {
                    icon: 'copy',
                    label: 'Copiar texto',
                    hidden: !lonely || lonely.revoked || !(lonely.transcript ?? lonely.body),
                    onPress: () => {
                      if (lonely) copy(lonely);
                      stop();
                    },
                  },
                  {
                    icon: 'forward',
                    label: 'Encaminhar',
                    hidden: !canWrite || !forwardable.length || forwardable.length < chosen.length,
                    onPress: () => setForwarding(true),
                  },
                  {
                    icon: 'ellipsis-v',
                    label: 'Mais opções',
                    hidden:
                      !lonely ||
                      !visibleOf(lonely).some(({ icon }) => icon === 'share-alt' || icon === 'bolt'),
                    menu: {
                      actions: lonely
                        ? visibleOf(lonely)
                            .filter(({ icon }) => icon === 'share-alt' || icon === 'bolt')
                            .map((action) => ({
                              ...action,
                              onPress: () => {
                                stop();
                                action.onPress();
                              },
                            }))
                        : [],
                    },
                  },
                ])
              : headerIcons([
                  {
                    icon: ANDROID ? 'ellipsis-v' : 'ellipsis-h',
                    label: 'Opções da conversa',
                    menu: {
                      actions: [
                        {
                          label: 'Dados do contato',
                          icon: 'user',
                          onPress: () => router.push(`/conversas/${id}/contato` as Href),
                        },
                        ...actions.menuOf(conversation),
                      ],
                    },
                  },
                ])
          }
        >
          {selecting ? (
            <Text variant="heading" accessibilityLiveRegion="polite">
              {ANDROID ? String(chosen.length) : 'Encaminhar'}
            </Text>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${name}. Dados do contato`}
              onPress={() => router.push(`/conversas/${id}/contato` as Href)}
              style={({ pressed }) => [styles.who, pressed && styles.pressed]}
            >
              <ContactAvatar conversation={conversation} size={38} />
              <View style={styles.names}>
                <Text variant="heading" numberOfLines={1}>
                  {name}
                </Text>
                <Text variant="small" tone="muted" numberOfLines={1}>
                  {[
                    conversation.status === 'CLOSED' && 'Arquivada',
                    conversation.phone !== name && conversation.phone,
                    summary.connections.length > 1 && connection?.name,
                    conversation.assignedTo?.name,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Dados do contato'}
                </Text>
              </View>
            </Pressable>
          )}
        </Bar>
        {!!conversation.handoffReason && (
          <View style={styles.handoff}>
            <Banner tone="warning" title="O Orvya IA passou esta conversa para a equipe">
              {conversation.handoffReason}
            </Banner>
          </View>
        )}
        <Thread
          ref={thread}
          entries={entries}
          query={query}
          bottom={dock}
          notice={
            importing ? `Importando as conversas do celular: ${connection.historyProgress ?? 0}%.` : null
          }
          empty={qr ? 'A conversa começa quando o cliente escrever.' : 'Envie um modelo para começar.'}
          renderEntry={renderEntry}
          onScroll={() => ANDROID && setFocus(null)}
        />
        {ANDROID && selecting && focus && inFocus && canReact(inFocus) && (
          <ReactionBar
            current={inFocus.reactions.out}
            onPick={(emoji) => {
              stop();
              react(inFocus, emoji);
            }}
            onMore={() => {
              stop();
              setReacting(inFocus.id);
            }}
            style={[
              styles.reactions,
              {
                top: Math.max(
                  insets.top + size.touch + space.lg,
                  focus.rect.y - REACTION_BAR_HEIGHT - space.xs,
                ),
              },
              inFocus.direction === 'OUT' ? styles.right : styles.left,
            ]}
          />
        )}
        <KeyboardStickyView
          offset={{ closed: 0, opened: keyboardGap }}
          pointerEvents="box-none"
          style={styles.dock}
        >
          <Dock space={dockSpace} onHeight={setDock}>
            {selecting && !ANDROID && (
              <View style={styles.forward}>
                <Text variant="input" accessibilityLiveRegion="polite" style={styles.fill}>
                  {forwardable.length === 1
                    ? '1 mensagem escolhida'
                    : `${forwardable.length} mensagens escolhidas`}
                </Text>
                <Button
                  title="Encaminhar"
                  icon="forward"
                  disabled={!forwardable.length}
                  onPress={() => setForwarding(true)}
                />
              </View>
            )}
            {/* Escondida, e não desmontada, durante a escolha: o texto e os arquivos da caixa continuam lá. */}
            <View style={selecting && !ANDROID && styles.hidden}>
              {!!closing && (
                <Text variant="small" tone="muted" align="center" style={styles.closing}>
                  {`Dá para escrever livremente por mais ${closing}. Depois, só com modelo.`}
                </Text>
              )}
              {blocked ? (
                <Banner tone="gray">{blocked}</Banner>
              ) : open ? (
                <Composer
                  conversation={conversation}
                  replyTo={replyTo}
                  onReplyDone={() => setReplyTo(null)}
                  canSuggest={
                    summary.ai &&
                    loaded &&
                    !conversation.secrecy &&
                    !!connection &&
                    connection.aiMode !== 'OFF'
                  }
                  onTemplate={qr ? undefined : () => setTemplates(true)}
                />
              ) : qr ? (
                <Banner tone="gray" title="Este contato ainda não escreveu para o número">
                  Escrever primeiro pelo Orvya pode levar a banimento. Use o WhatsApp do celular: quando a
                  pessoa responder, a conversa segue aqui.
                </Banner>
              ) : (
                <Banner
                  tone="gray"
                  title={
                    messages.some(({ direction }) => direction === 'IN')
                      ? 'A conversa está parada há mais de 24 horas'
                      : 'Comece com um modelo'
                  }
                  action={{ label: 'Enviar modelo', variant: 'primary', onPress: () => setTemplates(true) }}
                >
                  {messages.some(({ direction }) => direction === 'IN')
                    ? 'A Meta só libera a escrita livre quando o cliente manda uma nova mensagem.'
                    : 'A Meta só libera a escrita livre depois que o cliente responde.'}
                </Banner>
              )}
            </View>
          </Dock>
        </KeyboardStickyView>
      </View>

      {!ANDROID && focus && inFocus && (
        <MessageFocus
          rect={focus.rect}
          mine={inFocus.direction === 'OUT'}
          reaction={inFocus.reactions.out}
          actions={visibleOf(inFocus)}
          onReact={canReact(inFocus) ? (emoji) => react(inFocus, emoji) : undefined}
          onMore={() => setReacting(inFocus.id)}
          onClose={() => setFocus(null)}
        >
          <MessageBubble message={inFocus} {...bubbleOf(false)} />
        </MessageFocus>
      )}
      <EmojiSheet
        open={!!reacting}
        onClose={() => setReacting(null)}
        onPick={(emoji) => {
          const message = messages.find((one) => one.id === reacting);
          if (message) react(message, emoji);
        }}
      />
      {seeing && (
        <MediaViewer
          items={seeing.type === 'sticker' ? [seeing] : gallery}
          start={seeing.id}
          authorOf={(message) => senderOf(message) ?? (message.direction === 'IN' ? name : 'Escritório')}
          onClose={() => setViewing(null)}
        />
      )}
      <ForwardSheet
        open={forwarding}
        messages={forwardable}
        summary={summary}
        onClose={() => setForwarding(false)}
        onSent={(only) => {
          setForwarding(false);
          stop();
          if (only && only !== id) router.push(`/conversas/${only}` as Href);
        }}
      />
      <TemplateSheet open={templates} conversation={conversation} onClose={() => setTemplates(false)} />
      <QuickReplyForm draft={saving} onClose={() => setSaving(null)} />
      {actions.sheet}
    </Page>
  );
}

/** Barra do alto: a do sistema não comporta a foto e o nome que se tocam. */
function Bar({
  top,
  left,
  right,
  children,
}: {
  top: number;
  left: ReactNode;
  right: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={[styles.bar, { paddingTop: top + space.xs, backgroundColor: useBackdrop() }]}>
      <View style={styles.barRow}>
        {left}
        <View style={styles.fill}>{children}</View>
        {right}
      </View>
      <Fade edge="bottom" height={space.md} />
    </View>
  );
}

/** Fim da tela: guarda a margem do aparelho e diz às mensagens quanto espaço ocupa. */
function Dock({
  space: margin,
  onHeight,
  children,
}: {
  space: number;
  onHeight: (height: number) => void;
  children: ReactNode;
}) {
  return (
    <View
      onLayout={({ nativeEvent }) => onHeight(Math.round(nativeEvent.layout.height))}
      style={[styles.dockBody, { paddingBottom: margin, backgroundColor: useBackdrop() }]}
    >
      <Fade edge="top" height={space.md} />
      <View style={styles.dockColumn}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  bar: { zIndex: 1, paddingBottom: space.xs },
  barRow: {
    ...column,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: size.touch + space.xs,
    paddingHorizontal: space.md,
  },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: size.touch },
  names: { flex: 1, minWidth: 0 },
  pressed: { opacity: 0.6 },
  handoff: { ...column, paddingHorizontal: space.md, paddingBottom: space.sm },
  reactions: { position: 'absolute', zIndex: 2 },
  left: { left: space.md },
  right: { right: space.md },
  pending: { paddingHorizontal: space.md + 2, paddingVertical: 1 },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  dockBody: { paddingTop: space.xs },
  dockColumn: { ...column, paddingHorizontal: space.md },
  forward: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: MIC },
  hidden: { display: 'none' },
  closing: { paddingBottom: space.xs },
});
