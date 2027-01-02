import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Banner,
  Button,
  Dropdown,
  EmptyState,
  Icon,
  IconButton,
  Skeleton,
  useContextMenu,
  useToast,
  Tooltip,
} from '@orvya/ui';
import {
  Conversation as Scroll,
  ConversationContent,
  ConversationScrollButton,
  type ConversationContext,
} from '@/components/ai-elements/conversation';
import { ErrorCard } from '@/components/ErrorCard';
import { api } from '@/lib/api';
import { useQuickAdd } from '@/app/quickAdd';
import { usePerms } from '@/lib/auth';
import { dateTime, plural } from '@/lib/format';
import {
  flatten,
  isImporting,
  matterOf,
  useEvents,
  useMessagesOf,
  type ConversationDetail,
  type Message,
  type QuickReply,
  type Summary,
} from './api';
import { closeNotifications } from './browserPush';
import { Bubble } from './Bubble';
import { Composer } from './Composer';
import { ForwardModal, MAX_FORWARD } from './ForwardModal';
import { EventItem } from './EventItem';
import { canForward, closingSoon, dayTitle, duration, hour, windowOpen } from './format';
import { useInboxCommands } from './InboxCommands';
import { boxStyle, FileCard, photoBox } from './MediaCards';
import { useGroup, useStartPrivate } from './groups';
import { MediaViewer } from './MediaViewer';
import { MessageReceipts } from './MessageReceipts';
import { MessageBubble, showMessage } from './MessageBubble';
import { NoteBox } from './NoteBox';
import { hasCover, usePdfCover } from './pdfCover';
import { Quote } from './Quote';
import { TEMPLATE_TRIGGER, TemplateList } from './TemplateList';
import { canSendAgain, dismiss, resend, sendAgain, useOutbox, type Outgoing } from './outbox';
import { mergeTimeline } from './timeline';
import { useBlobUrl } from './useMedia';

/** O que se escreve na caixa: a resposta ao cliente ou a nota que só a equipe vê. */
export type WriteMode = 'reply' | 'note';

/** Mensagens e caixa de uma conversa. A chave é o id: trocar de conversa recomeça a rolagem e a resposta citada. */
export function Thread({
  conversation,
  summary,
  templates,
  onTemplates,
  mode,
  onMode,
  records,
  onOpen,
  onManageReplies,
}: {
  conversation: ConversationDetail;
  summary: Summary;
  /** Lista de modelos aberta. */
  templates: boolean;
  onTemplates: (open: boolean) => void;
  mode: WriteMode;
  onMode: (mode: WriteMode) => void;
  /** Mostra também quem atribuiu, fechou, adiou. */
  records: boolean;
  /** Abre outra conversa (a que recebeu o encaminhamento). */
  onOpen: (id: string) => void;
  onManageReplies: (open: { create?: string; edit?: QuickReply; body?: string } | null) => void;
}) {
  const id = conversation.id;
  const qc = useQueryClient();
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const query = useMessagesOf(id);
  const messages = useMemo(() => flatten(query.data), [query.data]);
  const events = useEvents(id).data;
  const items = useMemo(
    () => mergeTimeline(messages, events ?? [], { complete: query.isSuccess && !query.hasNextPage, records }),
    [messages, events, query.isSuccess, query.hasNextPage, records],
  );
  const commands = useInboxCommands();
  const outbox = useOutbox(id);
  const toast = useToast();
  const context = useContextMenu();
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  /** Mensagens marcadas para encaminhar; `null` fora da escolha. */
  const [picked, setPicked] = useState<string[] | null>(null);
  /** `viewer`: aberto pelo visualizador, sem passar pela escolha das mensagens. */
  const [forwarding, setForwarding] = useState<boolean | 'viewer'>(false);
  /** Mensagem do escritório num grupo: quem leu e quem recebeu. */
  const [receipts, setReceipts] = useState<Message | null>(null);
  const group = useGroup(id, !!conversation.isGroup).data;
  const startPrivate = useStartPrivate(conversation.connectionId, onOpen);
  /** Conversa só com quem escreveu no grupo. */
  const privately = (m: Message) => {
    const number =
      m.direction === 'IN' && group?.participants.find((p) => p.id === m.authorId && !p.me)?.number;
    return number && canWrite ? () => startPrivate.mutate(number) : undefined;
  };
  /** Mensagem aberta no visualizador. */
  const [viewing, setViewing] = useState<string | null>(null);
  /** Esta área inteira, onde se soltam os arquivos. */
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  /** Acima do cartão da caixa, onde os anexos esperam o envio. */
  const [tray, setTray] = useState<HTMLDivElement | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const scroll = useRef<ConversationContext>(null);
  const foot = useRef<HTMLDivElement>(null);
  const known = new Set(messages.map((m) => m.clientId));
  const pending = outbox.filter((o) => !known.has(o.clientId));
  const sentIds = new Set([...known, ...outbox.map((o) => o.clientId)]);
  const canWrite = !perms.readOnly && perms.can('records.create');
  /** A tarefa nasce ligada ao contato e ao processo da conversa, com a mensagem nas observações. */
  const createTask = (m: Message, text: string) =>
    quickAdd('TASK', {
      description: `${m.direction === 'OUT' ? 'Mensagem do escritório' : `Mensagem de ${m.author ?? conversation.name}`} no WhatsApp em ${dateTime(m.sentAt)}:\n${text}`,
      contactId: conversation.contact?.id,
      contactLabel: conversation.contact?.name,
      ...matterOf(conversation),
    });
  const connection = summary.connections.find((c) => c.id === conversation.connectionId);
  const qr = connection?.mode === 'QR';

  // A janela de 24 horas fecha com a conversa aberta na tela.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Lida só com a aba à vista: em segundo plano, a conversa continua contando como não lida.
  const read = useMutation({ mutationFn: () => api.post(`/whatsapp/conversations/${id}/read`) });
  const markRead = read.mutate;
  const unread = conversation.unread > 0;
  // Marcada como não lida: abrir tira a marca, e marcar com ela aberta vale até a próxima vez.
  const marked = useRef(conversation.markedUnread);
  useEffect(() => {
    if (!unread && !marked.current) return;
    const mark = () => {
      if (document.visibilityState !== 'visible') return;
      marked.current = false;
      markRead();
      void closeNotifications(id);
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [id, unread, conversation.lastMessageAt, markRead]);

  // Mensagens anteriores entram por cima sem tirar do lugar o que a pessoa está lendo.
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const { hasNextPage, fetchStatus } = query;
  const pages = query.data?.pages.length ?? 0;
  /** Quantas páginas a pessoa pediu. */
  const [wanted, setWanted] = useState(0);
  const older = hasNextPage && wanted > pages;
  const olderFailed = older && query.isError && fetchStatus === 'idle';
  const fetchOlder = () => {
    const el = scroll.current?.scrollRef.current;
    anchor.current = el ? { height: el.scrollHeight, top: el.scrollTop } : null;
    // Sem cancelar a atualização em andamento, que traz as mensagens novas.
    void query.fetchNextPage({ cancelRefetch: false });
  };
  const loadOlder = () => {
    setWanted(pages + 1);
    fetchOlder();
  };
  // Uma atualização da conversa no meio cancela a busca, que recomeça em seguida.
  useEffect(() => {
    if (older && !olderFailed && fetchStatus === 'idle') fetchOlder();
  });
  const first = items[0]?.id;
  useLayoutEffect(() => {
    const el = scroll.current?.scrollRef.current;
    if (el && anchor.current) el.scrollTop = anchor.current.top + el.scrollHeight - anchor.current.height;
    anchor.current = null;
  }, [first]);

  const sent = outbox.length;
  const before = useRef(sent);
  useEffect(() => {
    if (sent > before.current) void scroll.current?.scrollToBottom();
    before.current = sent;
  }, [sent]);

  // A nota que a própria pessoa escreve fica à vista, como a mensagem.
  const notes = events?.filter((e) => e.type === 'NOTE').length;
  const seenNotes = useRef(notes);
  useEffect(() => {
    if (mode === 'note' && seenNotes.current !== undefined && (notes ?? 0) > seenNotes.current)
      void scroll.current?.scrollToBottom();
    seenNotes.current = notes;
  }, [notes, mode]);

  const closeViewer = useCallback(() => setViewing(null), []);
  const picking = picked !== null;
  useEffect(() => {
    if (!picking || forwarding) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && setPicked(null);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [picking, forwarding]);
  const toggle = (messageId: string) => {
    if (!picked) return;
    if (picked.includes(messageId)) return setPicked(picked.filter((x) => x !== messageId));
    if (picked.length >= MAX_FORWARD)
      return void toast.warning(`Encaminhe até ${MAX_FORWARD} mensagens por vez.`);
    setPicked([...picked, messageId]);
  };
  // Na ordem da conversa, e não na dos cliques.
  const chosen = messages.filter((m) => picked?.includes(m.id) && canForward(m));

  const blocked = blockedReason(connection, canWrite, conversation);
  // Por QR Code, não há janela de 24 horas.
  const open = qr || windowOpen(conversation.windowEndsAt, now);
  const closing = open && !qr ? closingSoon(conversation.windowEndsAt, now) : null;
  const writing = canWrite ? mode : 'reply';
  const replyWith = (m: Message) => {
    setReplyTo(m);
    if (mode !== 'reply') onMode('reply');
  };

  return (
    <div ref={setStage} className="wa-page relative flex min-h-0 flex-1 flex-col">
      <Scroll
        className="min-h-0"
        contextRef={scroll}
        initial="instant"
        aria-label={`Mensagens com ${conversation.name}`}
      >
        <ConversationContent className="wa-messages gap-0 py-4">
          {query.isLoading && <Skeleton count={5} height={48} />}
          {query.isError && !messages.length && (
            <ErrorCard error={query.error} onRetry={() => query.refetch()} />
          )}
          {olderFailed && (
            <p role="alert" className="m-0 self-center text-xs text-destructive">
              Não foi possível carregar as mensagens anteriores.
            </p>
          )}
          {hasNextPage && (
            <Button
              size="sm"
              variant="ghost"
              className="self-center"
              loading={older && !olderFailed}
              onClick={loadOlder}
            >
              Mensagens anteriores
            </Button>
          )}
          {connection && isImporting(connection) && !hasNextPage && (
            <p role="status" className="wa-chip">
              Importando as conversas do celular: {connection.historyProgress ?? 0}%.
            </p>
          )}
          {query.isSuccess && !items.length && !pending.length && (
            <EmptyState
              compact
              title="Nenhuma mensagem ainda"
              description={qr ? 'Escreva a primeira mensagem.' : 'Envie um modelo para começar.'}
            />
          )}
          {items.map((item, n) => {
            const day = dayTitle(item.at);
            const m = item.kind === 'message' ? item.message : null;
            return (
              <Fragment key={item.id}>
                {(n === 0 || dayTitle(items[n - 1]!.at) !== day) && (
                  <div role="separator" aria-label={day} className="wa-chip">
                    {day}
                  </div>
                )}
                {item.kind === 'event' ? (
                  <EventItem event={item.event} conversationId={id} />
                ) : !m ? null : m.type === 'notice' ? (
                  <p className="wa-chip" data-notice="">
                    {m.notice}
                  </p>
                ) : (
                  <MessageBubble
                    message={m}
                    conversationId={id}
                    contact={conversation}
                    contactName={conversation.name}
                    first={item.first}
                    transcription={summary.transcription && canWrite}
                    secrecy={conversation.secrecy}
                    canReact={open && !blocked}
                    picking={
                      picked
                        ? {
                            on: picked.includes(m.id),
                            disabled: !canForward(m),
                            onToggle: () => toggle(m.id),
                          }
                        : undefined
                    }
                    onView={(v) => setViewing(v.id)}
                    onReply={open && !blocked ? replyWith : undefined}
                    onForward={canWrite && canForward(m) ? () => setPicked([m.id]) : undefined}
                    onContextMenu={context.open}
                    onSaveQuickReply={canWrite ? (body) => onManageReplies({ body }) : undefined}
                    onCreateTask={
                      canWrite && perms.canCreateActivity('TASK') ? (text) => createTask(m, text) : undefined
                    }
                    onReceipts={conversation.isGroup ? () => setReceipts(m) : undefined}
                    onPrivate={privately(m)}
                    onResend={
                      open && !blocked && canSendAgain(m, sentIds)
                        ? () => void sendAgain(qc, id, m)
                        : undefined
                    }
                  />
                )}
              </Fragment>
            );
          })}
          {pending.map((o, n) => (
            <PendingBubble
              key={o.clientId}
              item={o}
              first={n === 0 && messages.at(-1)?.origin !== 'OFFICE'}
              contactName={conversation.name}
              onRetry={() => resend(qc, id, o)}
              onDismiss={() => dismiss(id, o.clientId)}
            />
          ))}
        </ConversationContent>
        <Tooltip content="Ir para o fim da conversa">
          <ConversationScrollButton
            title={undefined}
            variant="outline"
            size="icon-lg"
            className="wa-to-end right-4 left-auto translate-x-0"
          >
            <Icon name="angle-down" />
          </ConversationScrollButton>
        </Tooltip>
      </Scroll>
      {picked && (
        <div
          role="group"
          aria-label="Encaminhar mensagens"
          className="flex min-h-16 items-center gap-3 border-t border-border bg-background px-4"
        >
          <IconButton
            label="Cancelar"
            variant="ghost"
            className="no-fill wa-tool"
            onClick={() => setPicked(null)}
          >
            <Icon name="times" />
          </IconButton>
          <p role="status" className="m-0 min-w-0 flex-1 text-base">
            {plural(chosen.length, 'mensagem escolhida', 'mensagens escolhidas')}
          </p>
          <IconButton
            label="Encaminhar"
            variant="ghost"
            className="no-fill wa-tool"
            disabled={!chosen.length}
            onClick={() => setForwarding(true)}
          >
            <Icon name="share-alt" />
          </IconButton>
        </div>
      )}
      <div ref={foot} className="relative">
        {templates && !blocked && !qr && (
          <TemplateList
            conversation={conversation}
            onClose={(refocus) => {
              onTemplates(false);
              if (refocus)
                requestAnimationFrame(() =>
                  foot.current?.querySelector<HTMLElement>(`[${TEMPLATE_TRIGGER}], textarea`)?.focus(),
                );
            }}
          />
        )}
        {/* Escondida, e não desmontada, durante a escolha: o texto e os arquivos da caixa continuam lá. */}
        <div className="px-3 pb-3" hidden={picking}>
          <div ref={setTray} hidden={writing !== 'reply'} />
          <div className="wa-box-card" data-mode={writing}>
            {canWrite && (
              <div className="wa-box-head">
                <ModeMenu mode={mode} onMode={onMode} />
                {closing && mode === 'reply' && (
                  <p role="status" className="m-0 min-w-0 flex-1 truncate text-xs text-muted-foreground">
                    Dá para escrever livremente por mais {closing}. Depois, só com modelo.
                  </p>
                )}
              </div>
            )}
            {canWrite && (
              <div className="wa-write" hidden={writing !== 'note'}>
                <NoteBox conversationId={id} active={writing === 'note'} />
              </div>
            )}
            {/* Escondida, e não desmontada, durante a nota, pelo mesmo motivo. */}
            <div className="wa-write" hidden={writing !== 'reply'}>
              <Foot
                blocked={blocked}
                open={open}
                onTemplate={() => onTemplates(!templates)}
                expanded={templates}
                never={!messages.some((m) => m.direction === 'IN')}
              >
                <Composer
                  conversation={conversation}
                  replyTo={replyTo}
                  onReplyDone={() => setReplyTo(null)}
                  canSuggest={
                    summary.ai && !conversation.secrecy && !!connection && connection.aiMode !== 'OFF'
                  }
                  onTemplate={qr ? undefined : () => onTemplates(true)}
                  onManageReplies={onManageReplies}
                  stage={picking || writing === 'note' ? null : stage}
                  tray={tray}
                  onSentThen={(then) =>
                    then === 'close'
                      ? commands.change([conversation], { status: 'CLOSED' })
                      : commands.snooze([conversation])
                  }
                />
              </Foot>
            </div>
          </div>
        </div>
      </div>
      {viewing && (
        <MediaViewer
          messages={messages}
          openId={viewing}
          contactName={conversation.name}
          onClose={closeViewer}
          onShow={(m) => {
            closeViewer();
            // Depois de o visualizador sair e a rolagem da página voltar.
            requestAnimationFrame(() => showMessage(m.id));
          }}
          onReply={
            open && !blocked
              ? (m) => {
                  closeViewer();
                  replyWith(m);
                }
              : undefined
          }
          onForward={
            canWrite
              ? (m) => {
                  closeViewer();
                  setPicked([m.id]);
                  setForwarding('viewer');
                }
              : undefined
          }
        />
      )}
      {forwarding && (
        <ForwardModal
          messages={chosen}
          summary={summary}
          onClose={() => {
            if (forwarding === 'viewer') setPicked(null);
            setForwarding(false);
          }}
          onSent={(only) => {
            setForwarding(false);
            setPicked(null);
            if (only && only !== id) onOpen(only);
          }}
        />
      )}
      {receipts && <MessageReceipts message={receipts} onClose={() => setReceipts(null)} />}
      {context.menu}
    </div>
  );
}

function blockedReason(
  connection: Summary['connections'][number] | undefined,
  canWrite: boolean,
  { blocked: contactBlocked, group }: Pick<ConversationDetail, 'blocked' | 'group'>,
) {
  if (!canWrite) return 'Seu acesso é só de leitura.';
  if (contactBlocked)
    return 'Este contato está bloqueado. Para voltar a conversar, use Desbloquear nas ações da conversa.';
  if (!connection || connection.status === 'DISCONNECTED')
    return 'Este número foi desconectado do Orvya. As mensagens ficam guardadas aqui.';
  if (connection.status === 'RECONNECT_REQUIRED')
    return 'Este número perdeu a conexão. Um administrador precisa conectar de novo em Configurações › Integrações.';
  if (connection.suspended) return 'Este número passou do limite do plano: recebe mensagens, mas não envia.';
  if (connection.needsPin)
    return 'Falta um administrador informar o PIN deste número em Configurações › Integrações.';
  if (group?.left)
    return 'Você não pode enviar mensagens para este grupo porque o número do escritório não faz mais parte dele.';
  if (group && !group.canSend) return 'Só administradores podem enviar mensagens.';
  return null;
}

/** Por onde sai o que se escreve, com a tecla de cada um. */
const MODES = [
  { mode: 'reply', label: 'WhatsApp', icon: 'whatsapp', shortcut: 'R' },
  { mode: 'note', label: 'Nota interna', icon: 'edit', shortcut: 'N' },
] as const;

/** Para quem é o que se escreve: o cliente, pelo WhatsApp, ou só a equipe. */
function ModeMenu({ mode, onMode }: { mode: WriteMode; onMode: (mode: WriteMode) => void }) {
  const current = MODES.find((m) => m.mode === mode) ?? MODES[0];
  return (
    <Dropdown
      className="wa-modes"
      trigger={(p) => (
        <button {...p} type="button" className="wa-choice">
          <Icon name={current.icon} aria-hidden />
          <span>{current.label}</span>
          <Icon name="sort-desc" aria-hidden />
        </button>
      )}
      items={MODES.map((m) => ({
        label: (
          <span className="wa-mode">
            <Icon name={m.icon} aria-hidden />
            <span>{m.label}</span>
            {m.mode === mode && <Icon name="check" aria-label="Em uso" />}
            <kbd aria-hidden>{m.shortcut}</kbd>
          </span>
        ),
        onClick: () => onMode(m.mode),
      }))}
    />
  );
}

function Foot({
  blocked,
  open,
  never,
  expanded,
  onTemplate,
  children,
}: {
  blocked: string | null;
  open: boolean;
  never: boolean;
  expanded: boolean;
  onTemplate: () => void;
  children: ReactNode;
}) {
  if (blocked) return <Banner tone="gray">{blocked}</Banner>;
  if (open) return children;
  return (
    <Banner
      tone="gray"
      title={never ? 'Comece com um modelo' : 'A conversa está parada há mais de 24 horas'}
      action={
        <Button size="sm" aria-expanded={expanded} {...{ [TEMPLATE_TRIGGER]: '' }} onClick={onTemplate}>
          Enviar modelo
        </Button>
      }
    >
      {never
        ? 'A Meta só libera a escrita livre depois que o cliente responde.'
        : 'A Meta só libera a escrita livre quando o cliente manda uma nova mensagem.'}
    </Banner>
  );
}

/** O arquivo a caminho, já no desenho final: a foto ou o cartão do documento. */
function PendingFile({ file, picture }: { file: File; picture: boolean }) {
  const url = useBlobUrl(picture ? file : null);
  const [box, setBox] = useState(() => photoBox(0, 0));
  const covered = !picture && hasCover(file.name, file.type, file.size);
  const cover = usePdfCover(covered ? file : null, 330);
  if (!picture)
    return (
      <span className="wa-doc">
        <FileCard name={file.name} size={file.size} cover={covered && !cover.failed ? cover : undefined} />
      </span>
    );
  return (
    <span className="wa-photo" style={boxStyle(box)}>
      {url && (
        <img
          src={url}
          alt={file.name}
          onLoad={(e) => setBox(photoBox(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight))}
        />
      )}
    </span>
  );
}

function PendingBubble({
  item,
  first,
  contactName,
  onRetry,
  onDismiss,
}: {
  item: Outgoing;
  first: boolean;
  contactName: string;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const failed = item.state === 'failed';
  const label =
    item.kind === 'voice'
      ? `Mensagem de voz (${duration(item.seconds)})`
      : item.kind === 'text'
        ? item.attachmentName
        : item.kind === 'forward'
          ? item.label
          : null;
  const file = item.kind === 'file' ? item.file : null;
  const doc = item.kind === 'document' ? item : null;
  const picture = !!file?.type.startsWith('image/');
  const body = item.kind === 'voice' ? '' : item.body;
  const meta = (
    <>
      <time dateTime={item.createdAt}>{hour(item.createdAt)}</time>
      <Icon name={failed ? 'exclamation-circle' : 'clock'} size="xs" aria-hidden />
    </>
  );
  return (
    <div className="wa-row" data-side="out" data-first={first || undefined}>
      <Bubble
        mine
        first={first}
        media={!!file || !!doc}
        photo={picture}
        over={picture && !body}
        line={!body && !picture}
        sending={!failed}
      >
        {item.kind === 'forward' && !item.again && (
          <span className="wa-from italic">
            <Icon name="share-alt" size="xs" aria-hidden />
            Encaminhada
          </span>
        )}
        {item.replyTo && (
          <span className="wa-quote">
            <Quote quoted={item.replyTo} contactName={contactName} />
          </span>
        )}
        {file && <PendingFile file={file} picture={picture} />}
        {doc && (
          <span className="wa-doc">
            <FileCard name={doc.name} size={doc.size} />
          </span>
        )}
        {label && (
          <span className="flex min-w-0 items-center gap-2 py-1 [overflow-wrap:anywhere]">
            <Icon name={item.kind === 'voice' ? 'microphone' : 'paperclip'} size="sm" aria-hidden />
            {label}
          </span>
        )}
        {body && (
          <p className="wa-text">
            {body}
            <span aria-hidden className="wa-meta-space">
              {meta}
            </span>
          </p>
        )}
        <span className="wa-meta">{meta}</span>
      </Bubble>
      {failed ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-end gap-1 pt-1 text-xs text-destructive"
        >
          <span>{item.error ?? 'Não foi possível enviar.'}</span>
          <Button size="xs" variant="outline" onClick={onRetry}>
            Tentar de novo
          </Button>
          <IconButton
            label="Descartar mensagem"
            variant="ghost"
            size="icon-xs"
            className="no-fill wa-mini-button"
            onClick={onDismiss}
          >
            <Icon name="times" />
          </IconButton>
        </div>
      ) : (
        <span role="status" className="sr-only">
          Enviando…
        </span>
      )}
    </div>
  );
}
