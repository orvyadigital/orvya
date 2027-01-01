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
import { IconButton } from '@/components/Button';
import { LiquidGlass } from '@/components/Glass';
import { floatingIcons, HeaderButton } from '@/components/Header';
import { Icon } from '@/components/Icon';
import type { MenuAction } from '@/components/Menu';
import { Banner, EmptyState, ErrorState } from '@/components/States';
import { Page, useBackdrop } from '@/components/Surface';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { useDockSpace, useKeyboardGap } from '@/features/assistente/useKeyboardGap';
import { openForm } from '@/features/comum/context';
import { DocumentPicker } from '@/features/documentos/DocumentPicker';
import { iphone } from '@/features/notificacoes/iphone';
import { api, ApiError } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { COPY_SHOWN_BY_SYSTEM } from '@/lib/device';
import { shareFile } from '@/lib/files';
import { dateTime, plural } from '@/lib/format';
import { openHref } from '@/lib/links';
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
import { PanelHost, useAttachPanel } from './AttachPanel';
import { Composer } from './Composer';
import { ContactAvatar } from './ContactAvatar';
import { setDraft } from './drafts';
import { EmojiSheet } from './EmojiPanel';
import { ForwardSheet, MAX_FORWARD } from './ForwardSheet';
import { membersLabel } from './groups';
import { blockedReason, isUnread } from './labels';
import { isSound, mediaRequest, soundQuery } from './media';
import { MediaViewer } from './MediaViewer';
import { MessageBubble, PendingBubble } from './MessageBubble';
import { MessageFocus, type Rect } from './MessageFocus';
import { MessageRow, Notice } from './MessageRow';
import { dismiss, forgetDelivered, resend, send, useOutbox } from './outbox';
import { isTurn, newTurn, onPlaybackEnd, pause, play, stopPlayback } from './playback';
import { QuickReplyForm, type ReplyDraft } from './QuickReplies';
import { quoteOf } from './Quote';
import { REACTION_BAR_HEIGHT, ReactionBar, ReactorsSheet, useReact } from './Reactions';
import { SendStage } from './SendStage';
import { isNotice, isReactable, senderOf, statusOf } from './status';
import { TemplateSheet } from './TemplateSheet';
import { Thread, type ThreadRef } from './Thread';
import { firstUnread, timeline, type Entry } from './timeline';
import type { ConversationDetail, Message, Summary } from './types';
import { useConversationActions } from './useConversationActions';
import { useStage } from './useStage';
import { MIC } from './VoiceBar';
import { Wallpaper } from './Wallpaper';

const ANDROID = Platform.OS === 'android';
/** Quanto tempo a dica fica embaixo do nome ao abrir a conversa. */
const HINT_MS = 4000;
/** Os avisos já deixam livre uma barra comum no fim da tela, menor que a caixa de mensagem. */
const TOAST_GAP = 56;
/** Quanto tempo a mensagem citada fica marcada depois de aparecer. */
const HIGHLIGHT_MS = 1600;
/** O iPhone só abre uma folha depois que a tela inteira de antes terminou de sair. */
const AFTER_VIEWER = ANDROID ? 0 : 350;

/** No Android, o que não cabe na barra da seleção fica em "Mais opções". */
const inMore = ({ icon }: MenuAction) =>
  icon === 'share-alt' || icon === 'check-square' || icon === 'bolt' || icon === 'info';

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
          action={{ label: 'Ver conversas', onPress: () => openHref('/conversas' as Href) }}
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
  const { id, name, isGroup, group } = conversation;
  const writing = useLocalSearchParams<{ escrever?: string }>().escrever === '1';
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
  const panel = useAttachPanel();
  const actions = useConversationActions(summary, goBack);
  const thread = useRef<ThreadRef>(null);
  const root = useRef<ComponentRef<typeof View>>(null);

  const [replyTo, setReplyTo] = useState<Message | null>(null);
  /** Mensagens escolhidas; `null` fora da seleção. */
  const [picked, setPicked] = useState<string[] | null>(null);
  /** Mensagem em destaque (iPhone) ou com as reações à mostra (Android). */
  const [focus, setFocus] = useState<{ id: string; rect: Rect } | null>(null);
  const [reacting, setReacting] = useState<string | null>(null);
  /** A mensagem do grupo com a lista de quem reagiu à mostra. */
  const [reacted, setReacted] = useState<{ id: string; open: boolean } | null>(null);
  const [forwarding, setForwarding] = useState(false);
  /** Encaminhada direto, pelo botão ao lado dela ou pelo visualizador, sem passar pela seleção. */
  const [quick, setQuick] = useState<Message | null>(null);
  const [viewing, setViewing] = useState<{ id: string; from?: Rect } | null>(null);
  const [openedAt] = useState(() => Date.now());
  const [templates, setTemplates] = useState(false);
  const [saving, setSaving] = useState<ReplyDraft | null>(null);
  /** Fotos e arquivos escolhidos: com algum, a conferência cobre a conversa. */
  const stage = useStage(id);
  const checking = stage.items.length > 0;
  /** Quantas vezes a conferência enviou: a caixa recomeça vazia, porque o texto dela foi na legenda. */
  const [staged, setStaged] = useState(0);
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [dock, setDock] = useState(space.sm + MIC + dockSpace);
  const [hint, setHint] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setHint(false), HINT_MS);
    return () => clearTimeout(timer);
  }, []);

  const connection = summary.connections.find((one) => one.id === conversation.connectionId);
  const qr = connection?.mode === 'QR';
  const canWrite = !perms.readOnly && perms.can('records.create');
  const blocked = blockedReason(connection, canWrite, conversation.blocked, group);
  // Por QR Code, não há janela de 24 horas.
  const open = qr || windowOpen(conversation.windowEndsAt, now);
  const closing = open && !qr && !blocked ? closingSoon(conversation.windowEndsAt, now) : null;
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
  useEffect(() => forgetDelivered(id, messages), [id, messages]);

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
  /** A tarefa nasce ligada ao contato e ao processo da conversa, com a mensagem nas observações. */
  const createTask = (message: Message, text: string) => {
    const { contact, matter } = conversation;
    const author =
      message.direction === 'OUT' ? 'Mensagem do escritório' : `Mensagem de ${senderOf(message) ?? name}`;
    openForm(
      '/atividades/nova',
      {
        contact: contact && { id: contact.id, label: contact.name },
        matter: matter?.id ? { id: matter.id, label: matter.title } : null,
      },
      { tipo: 'TASK', descricao: `${author} no WhatsApp em ${dateTime(message.sentAt)}:\n${text}` },
    );
  };
  /** Cada arquivo numa mensagem, com a própria legenda; a citação vai na primeira. */
  const sendStage = () => {
    stage.items.forEach(({ id: itemId, name: fileName, size: bytes, file }, index) => {
      const body = stage.captionOf(itemId).trim();
      void send(
        client,
        id,
        file
          ? { kind: 'file', body, file }
          : { kind: 'document', body, documentId: itemId, name: fileName, size: bytes },
        index === 0 && replyTo ? quoteOf(replyTo) : null,
      );
    });
    setDraft(id, '');
    setStaged(staged + 1);
    setReplyTo(null);
    stage.close();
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
        label: 'Dados da mensagem',
        icon: 'info',
        // Só o grupo diz quem recebeu e quem leu.
        hidden: !group || !statusOf(message) || !isReactable(message),
        onPress: () => router.push(`/conversas/${id}/mensagem?mensagem=${message.id}` as Href),
      },
      {
        label: 'Compartilhar arquivo',
        icon: 'share-alt',
        hidden: message.revoked || message.media?.status !== 'READY',
        onPress: () =>
          void shareFile(mediaRequest(message)).catch((error: unknown) => void toast.error(error)),
      },
      {
        label: 'Criar tarefa',
        icon: 'check-square',
        hidden: !text || !canWrite || !perms.canCreateActivity('TASK'),
        onPress: () => createTask(message, text!),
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
    panel.close();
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

  /** Desde quando as recebidas são novas para quem abriu a conversa: os áudios delas aparecem como não ouvidos. */
  const firstNew = mark && messages.find((message) => message.id === mark.id);
  const freshFrom = firstNew ? Date.parse(firstNew.sentAt) : openedAt;
  const quickForward = (message: Message) => {
    Keyboard.dismiss();
    setQuick(message);
    setForwarding(true);
  };
  const forwardPicked = () => {
    setQuick(null);
    setForwarding(true);
  };
  const bubbleOf = ({ first, last, message }: Entry) => ({
    conversationId: id,
    contact: conversation,
    contactName: name,
    first,
    last,
    transcription: summary.transcription && canWrite && !conversation.secrecy,
    fresh: message?.direction === 'IN' && Date.parse(message.sentAt) >= freshFrom,
    onOpenMedia: ({ id: messageId }: Message, from?: Rect) => {
      Keyboard.dismiss();
      // A voz não continua por baixo de um vídeo.
      pause();
      setViewing({ id: messageId, from });
    },
    onOpenQuote: (messageId: string) => void showQuoted(messageId),
  });
  const renderEntry = (entry: Entry) =>
    entry.message && isNotice(entry.message) ? (
      <Notice>{entry.message.notice ?? entry.message.body ?? 'O grupo mudou.'}</Notice>
    ) : entry.message ? (
      <MessageRow
        message={entry.message}
        bubble={bubbleOf(entry)}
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
        onForward={canWrite && canForward(entry.message) ? quickForward : undefined}
        onHold={hold}
        onToggle={toggle}
        onReactions={
          entry.message.reactors?.length
            ? ({ id: messageId }) => setReacted({ id: messageId, open: true })
            : canReact(entry.message)
              ? ({ id: messageId }) => setReacting(messageId)
              : undefined
        }
      />
    ) : (
      <View style={styles.pending}>
        <PendingBubble
          item={entry.pending}
          last={entry.last}
          contactName={name}
          onRetry={() => resend(client, id, entry.pending)}
          onDismiss={() => dismiss(id, entry.pending.clientId)}
        />
      </View>
    );

  const entryInFocus = focus ? entries.find(({ message }) => message?.id === focus.id) : undefined;
  const inFocus = entryInFocus?.message;
  const gallery = messages.filter(
    ({ type, media, revoked }) =>
      (type === 'image' || type === 'video') && media?.status === 'READY' && !revoked,
  );
  const seeing = messages.find((message) => message.id === viewing?.id);
  const importing = connection && isImporting(connection);
  const lonely = chosen.length === 1 ? chosen[0] : null;
  const reactedTo = messages.find((message) => message.id === reacted?.id);
  const info = isGroup ? 'Dados do grupo' : 'Dados do contato';
  // Depois da dica, só o que muda o atendimento: sem nada a dizer, o nome fica no meio da barra.
  const below = hint
    ? `clique para mostrar os ${info.toLowerCase()}`
    : [
        conversation.status === 'CLOSED' && 'Arquivada',
        group ? (group.members ?? membersLabel(group.size)) : null,
        summary.connections.length > 1 && connection?.name,
        conversation.assignedTo?.name,
      ]
        .filter(Boolean)
        .join(' · ');
  const who = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}. ${info}`}
      disabled={selecting}
      onPress={() => router.push(`/conversas/${id}/contato` as Href)}
      style={({ pressed }) => [styles.who, pressed && styles.pressed]}
    >
      <ContactAvatar conversation={conversation} size={size.control} />
      <View style={styles.fill}>
        <Text
          variant="heading"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.88}
          maxFontSizeMultiplier={1.3}
        >
          {name}
        </Text>
        {!!below && (
          <Text variant="small" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {below}
          </Text>
        )}
      </View>
    </Pressable>
  );

  return (
    <Page tab>
      <Stack.Screen options={{ headerShown: false, title: name, gestureEnabled: !checking }} />
      <Wallpaper />
      <View
        ref={root}
        collapsable={false}
        accessibilityElementsHidden={checking}
        importantForAccessibility={checking ? 'no-hide-descendants' : 'auto'}
        style={styles.fill}
      >
        <Bar
          top={insets.top}
          below={
            !!conversation.handoffReason && (
              <Banner tone="warning" title="O Orvya IA passou esta conversa para a equipe">
                {conversation.handoffReason}
              </Banner>
            )
          }
          left={
            selecting ? (
              ANDROID && floatingIcons([{ icon: 'times', label: 'Cancelar seleção', onPress: stop }])
            ) : (
              <Back unread={summary.unread - (isUnread(conversation) ? 1 : 0)} />
            )
          }
          right={
            selecting && !ANDROID ? (
              <LiquidGlass style={styles.cancel}>
                <HeaderButton title="Cancelar" accessibilityLabel="Cancelar seleção" onPress={stop} />
              </LiquidGlass>
            ) : selecting ? (
              floatingIcons([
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
                  onPress: forwardPicked,
                },
                {
                  icon: 'ellipsis-v',
                  label: 'Mais opções',
                  hidden: !lonely || !visibleOf(lonely).some(inMore),
                  menu: {
                    actions: lonely
                      ? visibleOf(lonely)
                          .filter(inMore)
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
            ) : (
              floatingIcons([
                {
                  icon: ANDROID ? 'ellipsis-v' : 'ellipsis-h',
                  label: 'Opções da conversa',
                  menu: {
                    actions: [
                      {
                        label: info,
                        icon: isGroup ? 'users' : 'user',
                        onPress: () => router.push(`/conversas/${id}/contato` as Href),
                      },
                      ...actions.menuOf(conversation),
                    ],
                  },
                },
              ])
            )
          }
        >
          {ANDROID && selecting ? (
            <Text variant="heading" accessibilityLiveRegion="polite">
              {String(chosen.length)}
            </Text>
          ) : (
            who
          )}
        </Bar>
        <Thread
          ref={thread}
          entries={entries}
          query={query}
          bottom={dock}
          lift={panel.lift}
          notice={
            importing ? `Importando as conversas do celular: ${connection.historyProgress ?? 0}%.` : null
          }
          empty={qr ? 'Escreva a primeira mensagem.' : 'Envie um modelo para começar.'}
          renderEntry={renderEntry}
          onScroll={() => {
            panel.close();
            if (ANDROID) setFocus(null);
          }}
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
          <PanelHost panel={panel} margin={dockSpace}>
            <Dock space={dockSpace} onHeight={setDock}>
              {selecting && !ANDROID && (
                <View style={styles.forward}>
                  <LiquidGlass style={styles.round}>
                    <IconButton
                      icon="forward"
                      label="Encaminhar"
                      disabled={!forwardable.length}
                      onPress={forwardPicked}
                    />
                  </LiquidGlass>
                  <LiquidGlass still style={styles.count}>
                    <Text variant="strong" accessibilityLiveRegion="polite">
                      {forwardable.length === 1 ? '1 selecionada' : `${forwardable.length} selecionadas`}
                    </Text>
                  </LiquidGlass>
                  {/* A contagem fica no meio da tela, com o mesmo espaço dos dois lados. */}
                  <View style={styles.round} />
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
                  <View style={styles.inset}>
                    <Banner tone="gray">{blocked}</Banner>
                  </View>
                ) : open ? (
                  <Composer
                    key={staged}
                    stage={stage}
                    conversation={conversation}
                    replyTo={replyTo}
                    onReplyDone={() => setReplyTo(null)}
                    panel={panel}
                    writing={writing && !staged}
                    canSuggest={
                      summary.ai &&
                      loaded &&
                      !conversation.secrecy &&
                      !!connection &&
                      connection.aiMode !== 'OFF'
                    }
                    onTemplate={qr ? undefined : () => setTemplates(true)}
                  />
                ) : (
                  <View style={styles.inset}>
                    <Banner
                      tone="gray"
                      title={
                        messages.some(({ direction }) => direction === 'IN')
                          ? 'A conversa está parada há mais de 24 horas'
                          : 'Comece com um modelo'
                      }
                      action={{
                        label: 'Enviar modelo',
                        variant: 'primary',
                        onPress: () => setTemplates(true),
                      }}
                    >
                      {messages.some(({ direction }) => direction === 'IN')
                        ? 'A Meta só libera a escrita livre quando o cliente manda uma nova mensagem.'
                        : 'A Meta só libera a escrita livre depois que o cliente responde.'}
                    </Banner>
                  </View>
                )}
              </View>
            </Dock>
          </PanelHost>
        </KeyboardStickyView>
      </View>

      {checking && (
        <SendStage
          conversationId={id}
          contactName={name}
          stage={stage}
          onCreateReply={setSaving}
          onSend={sendStage}
        />
      )}
      {!ANDROID && focus && entryInFocus && inFocus && (
        <MessageFocus
          rect={focus.rect}
          mine={inFocus.direction === 'OUT'}
          reaction={inFocus.reactions.out}
          actions={visibleOf(inFocus)}
          onReact={canReact(inFocus) ? (emoji) => react(inFocus, emoji) : undefined}
          onMore={() => setReacting(inFocus.id)}
          onClose={() => setFocus(null)}
        >
          <MessageBubble message={inFocus} {...bubbleOf(entryInFocus)} />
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
      <ReactorsSheet
        open={!!reacted?.open}
        message={reactedTo}
        onRemove={reactedTo && canReact(reactedTo) ? (emoji) => react(reactedTo, emoji) : undefined}
        onClose={() => setReacted((current) => current && { ...current, open: false })}
      />
      {seeing && (
        <MediaViewer
          items={seeing.type === 'sticker' ? [seeing] : gallery}
          start={seeing.id}
          from={viewing?.from}
          authorOf={(message) => senderOf(message) ?? (message.direction === 'IN' ? name : 'Escritório')}
          canReply={canReact}
          canForward={(message) => canWrite && canForward(message)}
          onReact={react}
          onMoreReactions={({ id: messageId }) => {
            setViewing(null);
            setTimeout(() => setReacting(messageId), AFTER_VIEWER);
          }}
          onReply={(message) => {
            setViewing(null);
            reply(message);
          }}
          onForward={(message) => {
            setViewing(null);
            setTimeout(() => quickForward(message), AFTER_VIEWER);
          }}
          onClose={() => setViewing(null)}
        />
      )}
      <ForwardSheet
        open={forwarding}
        messages={quick ? [quick] : forwardable}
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
      <DocumentPicker
        multiple
        open={stage.browsing}
        onClose={stage.stopBrowsing}
        onPick={stage.addDocuments}
        excludeIds={stage.items.flatMap(({ document }) => document?.id ?? [])}
      />
      {actions.sheet}
    </Page>
  );
}

/** Barra do alto, numa faixa da cor da tela: a do sistema não comporta a foto e o nome que se tocam. */
function Bar({
  top,
  left,
  right,
  below,
  children,
}: {
  top: number;
  left: ReactNode;
  right: ReactNode;
  /** Aviso preso à barra. */
  below: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={[styles.bar, { backgroundColor: useBackdrop(), paddingTop: top + space.xs }]}>
      <View style={styles.barRow}>
        {left}
        <View style={styles.fill}>{children}</View>
        {right}
      </View>
      {below && <View style={styles.below}>{below}</View>}
    </View>
  );
}

/** O voltar conta as outras conversas que esperam leitura, como o do WhatsApp. */
function Back({ unread }: { unread: number }) {
  if (unread < 1) return floatingIcons([{ icon: 'back', label: 'Voltar', onPress: goBack }]);
  return (
    <LiquidGlass style={styles.back}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Voltar, ${plural(unread, 'conversa não lida', 'conversas não lidas')}`}
        onPress={goBack}
        style={({ pressed }) => [styles.backPress, pressed && styles.pressed]}
      >
        <Icon name="back" size="button" />
        <Text variant="input" maxFontSizeMultiplier={1.2}>
          {unread > 99 ? '99+' : String(unread)}
        </Text>
      </Pressable>
    </LiquidGlass>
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
      <View style={column}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  bar: { zIndex: 1, paddingBottom: 10 },
  barRow: {
    ...column,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: size.touch,
    paddingHorizontal: space.lg,
  },
  back: { borderRadius: size.touch / 2 },
  backPress: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: size.touch,
    paddingLeft: space.sm,
    paddingRight: space.md + 2,
  },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: size.touch },
  pressed: { opacity: 0.6 },
  cancel: { minHeight: size.touch, justifyContent: 'center', borderRadius: size.touch / 2 },
  below: { ...column, paddingHorizontal: space.md, paddingTop: space.xs, paddingBottom: space.xs },
  reactions: { position: 'absolute', zIndex: 2 },
  left: { left: space.md },
  right: { right: space.md },
  pending: { paddingHorizontal: space.lg, paddingVertical: 2 },
  dock: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  dockBody: { paddingTop: space.xs },
  inset: { paddingHorizontal: space.md, paddingTop: space.xs },
  forward: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: MIC,
    paddingHorizontal: space.md,
  },
  round: { width: size.touch, height: size.touch, borderRadius: size.touch / 2 },
  count: {
    minHeight: size.touch,
    justifyContent: 'center',
    paddingHorizontal: space.xl,
    borderRadius: size.touch / 2,
  },
  hidden: { display: 'none' },
  closing: { paddingHorizontal: space.md, paddingBottom: space.xs },
});
