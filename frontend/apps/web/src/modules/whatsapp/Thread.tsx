import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Banner, Button, EmptyState, Icon, IconButton, Skeleton, useContextMenu, useToast } from '@orvya/ui';
import {
  Conversation as Scroll,
  ConversationContent,
  ConversationScrollButton,
  type ConversationContext,
} from '@/components/ai-elements/conversation';
import { ErrorCard } from '@/components/ErrorCard';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import {
  flatten,
  isImporting,
  useMessagesOf,
  type ConversationDetail,
  type Message,
  type QuickReply,
  type Summary,
} from './api';
import { Bubble, Quote } from './Bubble';
import { Composer } from './Composer';
import { ForwardModal, MAX_FORWARD } from './ForwardModal';
import { canForward, closingSoon, dayTitle, duration, hour, startsTurn, windowOpen } from './format';
import { MessageBubble } from './MessageBubble';
import { dismiss, resend, useOutbox, type Outgoing } from './outbox';

/** Mensagens e caixa de uma conversa. A chave é o id: trocar de conversa recomeça a rolagem e a resposta citada. */
export function Thread({
  conversation,
  summary,
  onTemplate,
  onOpen,
  onManageReplies,
}: {
  conversation: ConversationDetail;
  summary: Summary;
  onTemplate: () => void;
  /** Abre outra conversa (a que recebeu o encaminhamento). */
  onOpen: (id: string) => void;
  onManageReplies: (open: { create?: string; edit?: QuickReply; body?: string } | null) => void;
}) {
  const id = conversation.id;
  const qc = useQueryClient();
  const perms = usePerms();
  const query = useMessagesOf(id);
  const messages = useMemo(() => flatten(query.data), [query.data]);
  const outbox = useOutbox(id);
  const toast = useToast();
  const context = useContextMenu();
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  /** Mensagens marcadas para encaminhar; `null` fora da escolha. */
  const [picked, setPicked] = useState<string[] | null>(null);
  const [forwarding, setForwarding] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const scroll = useRef<ConversationContext>(null);
  const known = new Set(messages.map((m) => m.clientId));
  const pending = outbox.filter((o) => !known.has(o.clientId));
  const canWrite = !perms.readOnly && perms.can('records.create');
  const connection = summary.connections.find((c) => c.id === conversation.connectionId);

  // A janela de 24 horas fecha com a conversa aberta na tela.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Lida só com a aba à vista: em segundo plano, a conversa continua contando como não lida.
  const read = useMutation({ mutationFn: () => api.post(`/whatsapp/conversations/${id}/read`) });
  const markRead = read.mutate;
  const unread = conversation.unread > 0;
  useEffect(() => {
    if (!unread) return;
    const mark = () => {
      if (document.visibilityState === 'visible') markRead();
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [unread, conversation.lastMessageAt, markRead]);

  // Mensagens anteriores entram por cima sem tirar do lugar o que a pessoa está lendo.
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const loadOlder = () => {
    const el = scroll.current?.scrollRef.current;
    anchor.current = el ? { height: el.scrollHeight, top: el.scrollTop } : null;
    void query.fetchNextPage();
  };
  const first = messages[0]?.id;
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

  const blocked = blockedReason(connection, canWrite);
  const open = windowOpen(conversation.windowEndsAt, now);
  const closing = open ? closingSoon(conversation.windowEndsAt, now) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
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
          {query.hasNextPage && (
            <Button
              size="sm"
              variant="ghost"
              className="self-center"
              loading={query.isFetchingNextPage}
              onClick={loadOlder}
            >
              Mensagens anteriores
            </Button>
          )}
          {connection && isImporting(connection) && !query.hasNextPage && (
            <p role="status" className="wa-chip">
              Importando as conversas do celular: {connection.historyProgress ?? 0}%.
            </p>
          )}
          {query.isSuccess && !messages.length && !pending.length && (
            <EmptyState compact title="Nenhuma mensagem ainda" description="Envie um modelo para começar." />
          )}
          {messages.map((m, n) => {
            const day = dayTitle(m.sentAt);
            return (
              <Fragment key={m.id}>
                {(n === 0 || dayTitle(messages[n - 1].sentAt) !== day) && (
                  <div role="separator" aria-label={day} className="wa-chip">
                    {day}
                  </div>
                )}
                <MessageBubble
                  message={m}
                  conversationId={id}
                  contact={conversation}
                  contactName={conversation.name}
                  first={startsTurn(m, messages[n - 1])}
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
                  onReply={open && !blocked ? setReplyTo : undefined}
                  onForward={canWrite && canForward(m) ? () => setPicked([m.id]) : undefined}
                  onContextMenu={context.open}
                  onSaveQuickReply={canWrite ? (body) => onManageReplies({ body }) : undefined}
                />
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
        <ConversationScrollButton
          variant="outline"
          size="icon-lg"
          className="right-4 left-auto translate-x-0 rounded-full!"
        >
          <Icon name="angle-down" />
        </ConversationScrollButton>
      </Scroll>
      {picked && (
        <div
          role="group"
          aria-label="Encaminhar mensagens"
          className="flex min-h-16 items-center gap-3 border-t border-border px-4"
        >
          <IconButton
            label="Cancelar"
            variant="ghost"
            className="no-fill rounded-full!"
            onClick={() => setPicked(null)}
          >
            <Icon name="times" />
          </IconButton>
          <p role="status" className="m-0 min-w-0 flex-1 text-base">
            {chosen.length === 1 ? '1 mensagem escolhida' : `${chosen.length} mensagens escolhidas`}
          </p>
          <IconButton
            label="Encaminhar"
            variant="ghost"
            className="no-fill rounded-full!"
            disabled={!chosen.length}
            onClick={() => setForwarding(true)}
          >
            <Icon name="undo" className="-scale-x-100" />
          </IconButton>
        </div>
      )}
      {/* Escondida, e não desmontada, durante a escolha: o texto e os arquivos da caixa continuam lá. */}
      <div className="px-3 pb-3" hidden={picking}>
        {closing && canWrite && (
          <p role="status" className="m-0 pb-1.5 text-center text-xs text-muted-foreground">
            Dá para escrever livremente por mais {closing}. Depois, só com modelo.
          </p>
        )}
        <Foot
          blocked={blocked}
          open={open}
          onTemplate={onTemplate}
          never={!messages.some((m) => m.direction === 'IN')}
        >
          <Composer
            conversation={conversation}
            replyTo={replyTo}
            onReplyDone={() => setReplyTo(null)}
            canSuggest={summary.ai && !conversation.secrecy && !!connection && connection.aiMode !== 'OFF'}
            onTemplate={onTemplate}
            onManageReplies={onManageReplies}
          />
        </Foot>
      </div>
      {forwarding && (
        <ForwardModal
          messages={chosen}
          summary={summary}
          onClose={() => setForwarding(false)}
          onSent={(only) => {
            setForwarding(false);
            setPicked(null);
            if (only && only !== id) onOpen(only);
          }}
        />
      )}
      {context.menu}
    </div>
  );
}

function blockedReason(connection: Summary['connections'][number] | undefined, canWrite: boolean) {
  if (!canWrite) return 'Seu acesso é só de leitura.';
  if (!connection || connection.status === 'DISCONNECTED')
    return 'Este número foi desconectado do Orvya. As mensagens ficam guardadas aqui.';
  if (connection.status === 'RECONNECT_REQUIRED')
    return 'Este número perdeu a conexão. Um administrador precisa conectar de novo em Configurações › Integrações.';
  if (connection.suspended) return 'Este número passou do limite do plano: recebe mensagens, mas não envia.';
  if (connection.needsPin)
    return 'Falta um administrador informar o PIN deste número em Configurações › Integrações.';
  return null;
}

function Foot({
  blocked,
  open,
  never,
  onTemplate,
  children,
}: {
  blocked: string | null;
  open: boolean;
  never: boolean;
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
        <Button size="sm" onClick={onTemplate}>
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
      : item.kind === 'file'
        ? item.file.name
        : item.kind === 'text'
          ? item.attachmentName
          : item.kind === 'forward'
            ? item.label
            : null;
  const body = item.kind === 'voice' ? '' : item.body;
  const meta = (
    <>
      <time dateTime={item.createdAt}>{hour(item.createdAt)}</time>
      <Icon name={failed ? 'exclamation-circle' : 'clock'} size="xs" aria-hidden />
    </>
  );
  return (
    <div className="wa-row" data-side="out" data-first={first || undefined}>
      <Bubble mine first={first} line={!body} sending={!failed}>
        {item.kind === 'forward' && (
          <span className="wa-from italic">
            <Icon name="undo" size="xs" className="-scale-x-100" aria-hidden />
            Encaminhada
          </span>
        )}
        {item.replyTo && (
          <span className="wa-quote mb-1">
            <Quote
              author={item.replyTo.direction === 'OUT' ? 'Escritório' : contactName}
              text={item.replyTo.preview}
            />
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
          <IconButton label="Descartar mensagem" variant="ghost" size="icon-xs" onClick={onDismiss}>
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
