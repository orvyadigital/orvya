import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Banner, Button, EmptyState, Icon, IconButton, Skeleton } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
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
import { Composer } from './Composer';
import { closingSoon, dayTitle, duration, windowOpen } from './format';
import { MessageBubble } from './MessageBubble';
import { dismiss, resend, useOutbox, type Outgoing } from './outbox';

const COLUMN = 'mx-auto w-full max-w-3xl px-4';

/** Mensagens e caixa de uma conversa. A chave é o id: trocar de conversa recomeça a rolagem e a resposta citada. */
export function Thread({
  conversation,
  summary,
  onTemplate,
  onManageReplies,
}: {
  conversation: ConversationDetail;
  summary: Summary;
  onTemplate: () => void;
  onManageReplies: (open: { create?: string; edit?: QuickReply; body?: string } | null) => void;
}) {
  const id = conversation.id;
  const qc = useQueryClient();
  const perms = usePerms();
  const query = useMessagesOf(id);
  const messages = useMemo(() => flatten(query.data), [query.data]);
  const outbox = useOutbox(id);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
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
        <ConversationContent className={cn(COLUMN, 'gap-3 pt-6 pb-8')}>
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
            <p role="status" className="m-0 self-center text-xs text-muted-foreground">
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
                  <div role="separator" aria-label={day} className="captain-day">
                    {day}
                  </div>
                )}
                <MessageBubble
                  message={m}
                  conversationId={id}
                  transcription={summary.transcription && canWrite}
                  secrecy={conversation.secrecy}
                  onReply={canWrite && open ? setReplyTo : undefined}
                  onSaveQuickReply={canWrite ? (body) => onManageReplies({ body }) : undefined}
                />
              </Fragment>
            );
          })}
          {pending.map((o) => (
            <PendingBubble
              key={o.clientId}
              item={o}
              onRetry={() => resend(qc, id, o)}
              onDismiss={() => dismiss(id, o.clientId)}
            />
          ))}
        </ConversationContent>
        <ConversationScrollButton variant="outline" />
      </Scroll>
      <div className={cn(COLUMN, 'pb-4')}>
        {closing && canWrite && (
          <p role="status" className="m-0 pb-1.5 text-center text-xs text-muted-foreground">
            Dá para escrever livremente por mais {closing}. Depois, só com modelo.
          </p>
        )}
        <Foot
          blocked={blockedReason(connection, canWrite)}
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
  onRetry,
  onDismiss,
}: {
  item: Outgoing;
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
          : null;
  const body = item.kind === 'voice' ? '' : item.body;
  return (
    <div className="flex max-w-[min(85%,42rem)] flex-col items-end gap-1 self-end">
      <div
        className={cn(
          'flex flex-col gap-1.5 rounded-2xl bg-muted px-3.5 py-2.5 text-sm',
          !failed && 'opacity-70',
        )}
      >
        {label && (
          <span className="flex items-center gap-2">
            <Icon name={item.kind === 'voice' ? 'microphone' : 'paperclip'} size="sm" aria-hidden />
            {label}
          </span>
        )}
        {body && <p className="m-0 [overflow-wrap:anywhere] whitespace-pre-wrap">{body}</p>}
      </div>
      {failed ? (
        <div role="alert" className="flex flex-wrap items-center justify-end gap-1 text-xs text-destructive">
          <span>{item.error ?? 'Não foi possível enviar.'}</span>
          <Button size="xs" variant="outline" onClick={onRetry}>
            Tentar de novo
          </Button>
          <IconButton label="Descartar mensagem" variant="ghost" size="icon-xs" onClick={onDismiss}>
            <Icon name="times" />
          </IconButton>
        </div>
      ) : (
        <span role="status" className="flex items-center gap-1 px-1 text-xs text-muted-foreground">
          <Icon name="clock" size="xs" aria-hidden /> Enviando…
        </span>
      )}
    </div>
  );
}
