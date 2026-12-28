import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Dropdown, Icon, IconButton, Modal, useToast, type MenuItem } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import { Spinner } from '@orvya/ui/shadcn/spinner';
import { api, errorMessage } from '@/lib/api';
import { keys, type Message } from './api';
import { fileSize, formatText, hour } from './format';
import { useMedia, useSeen } from './useMedia';

type SentStatus = Exclude<Message['status'], 'RECEIVED'>;
const STATUS_ICON: Record<SentStatus, IconName> = {
  SENDING: 'clock',
  SENT: 'check',
  DELIVERED: 'check-double',
  READ: 'check-double',
  FAILED: 'exclamation-circle',
  UNCONFIRMED: 'question-circle',
};
const STATUS: Record<SentStatus, { label: string; className?: string }> = {
  SENDING: { label: 'Enviando' },
  SENT: { label: 'Enviada' },
  DELIVERED: { label: 'Entregue' },
  READ: { label: 'Lida', className: 'text-primary' },
  FAILED: { label: 'Não enviada', className: 'text-destructive' },
  UNCONFIRMED: { label: 'Envio não confirmado', className: 'text-warning' },
};

function FormattedText({ text }: { text: string }) {
  return (
    <p className="m-0 [overflow-wrap:anywhere] whitespace-pre-wrap">
      {formatText(text).map((part, n) =>
        part.href ? (
          <a key={n} href={part.href} target="_blank" rel="noopener noreferrer">
            {part.text}
          </a>
        ) : part.style === 'bold' ? (
          <strong key={n}>{part.text}</strong>
        ) : part.style === 'italic' ? (
          <em key={n}>{part.text}</em>
        ) : part.style === 'strike' ? (
          <s key={n}>{part.text}</s>
        ) : part.style === 'code' ? (
          <code key={n}>{part.text}</code>
        ) : (
          part.text
        ),
      )}
    </p>
  );
}

const MEDIA_LABEL: Record<string, string> = {
  image: 'Foto',
  sticker: 'Figurinha',
  video: 'Vídeo',
  audio: 'Áudio',
  voice: 'Mensagem de voz',
  document: 'Documento',
};

function Media({ message, conversationId }: { message: Message; conversationId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const media = message.media!;
  const { ref, seen } = useSeen<HTMLDivElement>();
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState(false);
  const label = MEDIA_LABEL[message.type] ?? 'Arquivo';
  const picture = message.type === 'image' || message.type === 'sticker';
  const sound = message.type === 'voice' || message.type === 'audio';
  // Vídeo só é baixado no clique; foto e áudio, quando chegam perto da tela.
  const file = useMedia(
    media.status === 'READY' ? `/whatsapp/messages/${message.id}/media` : null,
    message.type === 'video' ? wanted : (picture || sound) && seen,
  );
  const retry = useMutation({
    mutationFn: () => api.post(`/whatsapp/messages/${message.id}/media/retry`),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.messages(conversationId) }),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const download = useMutation({
    mutationFn: () =>
      api.download(`/whatsapp/messages/${message.id}/media`, { download: 1 }, media.name ?? 'arquivo'),
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (media.status === 'EXPIRED')
    return (
      <p className="m-0 text-sm text-muted-foreground">
        {label}: o arquivo não está mais disponível na Meta.
      </p>
    );
  if (media.status === 'FAILED')
    return (
      <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        Não foi possível baixar o arquivo.
        <Button size="sm" variant="outline" loading={retry.isPending} onClick={() => retry.mutate()}>
          Tentar de novo
        </Button>
      </p>
    );
  if (media.status === 'PENDING')
    return (
      <p className="m-0 flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-3.5" /> Recebendo {label.toLowerCase()}…
      </p>
    );
  if (file.error)
    return (
      <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {label} não carregou.
        <Button size="sm" variant="outline" onClick={() => void file.refetch()}>
          Tentar de novo
        </Button>
      </p>
    );

  if (picture)
    return (
      <div ref={ref}>
        {file.url ? (
          <button
            type="button"
            className="block cursor-zoom-in"
            aria-label={`Ampliar ${label.toLowerCase()}`}
            onClick={() => setOpen(true)}
          >
            <img
              src={file.url}
              alt={message.body || label}
              className={cn(
                'block rounded-lg object-contain',
                message.type === 'sticker' ? 'max-h-36' : 'max-h-72 max-w-full',
              )}
            />
          </button>
        ) : (
          <div className="flex h-40 w-56 max-w-full items-center justify-center rounded-lg bg-muted">
            <Spinner />
          </div>
        )}
        {open && file.url && (
          <Modal
            open
            onClose={() => setOpen(false)}
            title={label}
            size="full"
            headerActions={
              <IconButton label="Baixar" variant="ghost" size="icon-sm" onClick={() => download.mutate()}>
                <Icon name="download" />
              </IconButton>
            }
          >
            <img
              src={file.url}
              alt={message.body || label}
              className="mx-auto block max-h-[75dvh] max-w-full object-contain"
            />
          </Modal>
        )}
      </div>
    );

  if (sound)
    return (
      <div ref={ref} className="w-72 max-w-full">
        {file.url ? (
          <audio controls src={file.url} className="block h-10 w-full" aria-label={label} />
        ) : (
          <div className="flex h-10 items-center gap-2 text-sm text-muted-foreground">
            <Spinner className="size-3.5" /> {label}
          </div>
        )}
      </div>
    );

  if (message.type === 'video')
    return file.url ? (
      <video controls src={file.url} className="block max-h-72 max-w-full rounded-lg" aria-label={label} />
    ) : (
      <Button
        variant="outline"
        size="sm"
        icon={<Icon name="play" />}
        loading={file.loading}
        onClick={() => setWanted(true)}
      >
        Ver vídeo{media.size ? ` (${fileSize(media.size)})` : ''}
      </Button>
    );

  return (
    <button
      type="button"
      disabled={download.isPending}
      onClick={() => download.mutate()}
      className="flex w-full max-w-80 min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-border bg-background px-3 py-2 text-left hover:bg-action-hover"
    >
      <Icon name={media.mime === 'application/pdf' ? 'file-pdf' : 'file-alt'} aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{media.name ?? label}</span>
        {media.size !== null && (
          <span className="block text-xs text-muted-foreground">{fileSize(media.size)}</span>
        )}
      </span>
      {download.isPending ? (
        <Spinner className="size-3.5" />
      ) : (
        <Icon name="download" size="sm" aria-label="Baixar" />
      )}
    </button>
  );
}

function Transcript({
  message,
  conversationId,
  available,
}: {
  message: Message;
  conversationId: string;
  available: boolean;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const ask = useMutation({
    mutationFn: () => api.post(`/whatsapp/messages/${message.id}/transcribe`),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.messages(conversationId) }),
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (message.transcript)
    return (
      <p className="m-0 text-sm [overflow-wrap:anywhere] whitespace-pre-wrap text-muted-foreground">
        <span className="sr-only">Transcrição: </span>
        {message.transcript}
      </p>
    );
  if (message.media?.status !== 'READY') return null;
  if (message.transcriptStatus === 'PENDING')
    return <p className="m-0 text-xs text-muted-foreground">Transcrevendo…</p>;
  if (!available) return null;
  return (
    <button
      type="button"
      className="w-fit cursor-pointer text-xs text-primary-text hover:underline"
      disabled={ask.isPending}
      onClick={() => ask.mutate()}
    >
      {message.transcriptStatus === 'FAILED' ? 'Tentar transcrever de novo' : 'Transcrever'}
    </button>
  );
}

/** Balão da conversa: o do cliente à esquerda, com borda; o do escritório à direita, no tom da pergunta do Orvya IA. */
export function MessageBubble({
  message,
  conversationId,
  transcription,
  secrecy,
  onReply,
  onSaveQuickReply,
}: {
  message: Message;
  conversationId: string;
  transcription: boolean;
  /** Processo em segredo de justiça: o áudio não sai para a transcrição. */
  secrecy: boolean;
  onReply?: (message: Message) => void;
  onSaveQuickReply?: (body: string) => void;
}) {
  const toast = useToast();
  const mine = message.direction === 'OUT';
  const sent = mine && !message.revoked && message.status !== 'RECEIVED' ? message.status : null;
  const status = sent && STATUS[sent];
  const from =
    message.origin === 'AI'
      ? 'Orvya IA'
      : message.origin === 'PHONE'
        ? 'Pelo celular'
        : message.origin === 'OFFICE'
          ? message.sentBy
          : null;
  const reactions = Object.values(message.reactions).filter(Boolean);
  const text = message.transcript ?? message.body;
  const menu: MenuItem[] = [
    { label: 'Responder', icon: <Icon name="undo" />, hidden: !onReply, onClick: () => onReply?.(message) },
    {
      label: 'Copiar texto',
      icon: <Icon name="copy" />,
      hidden: !text,
      onClick: () =>
        void navigator.clipboard
          .writeText(text ?? '')
          .then(() => toast.success('Texto copiado.'))
          .catch(() => toast.error('Não foi possível copiar o texto.')),
    },
    {
      label: 'Salvar como resposta rápida',
      icon: <Icon name="bolt" />,
      hidden: !mine || !message.body || !onSaveQuickReply,
      onClick: () => onSaveQuickReply?.(message.body ?? ''),
    },
  ];
  return (
    <div
      id={`wa-${message.id}`}
      className={cn(
        'group/message flex max-w-[min(85%,42rem)] flex-col gap-1',
        mine ? 'items-end self-end' : 'items-start self-start',
      )}
    >
      {from && (
        <span className="flex items-center gap-1 px-1 text-xs text-muted-foreground">
          {message.origin === 'AI' && <Icon name="sparkles" size="xs" aria-hidden />}
          {message.origin === 'PHONE' && <Icon name="mobile" size="xs" aria-hidden />}
          {from}
        </span>
      )}
      <div className={cn('flex max-w-full items-center gap-1', mine && 'flex-row-reverse')}>
        <div
          className={cn(
            'flex min-w-0 flex-col gap-2 rounded-2xl px-3.5 py-2.5 text-sm',
            mine ? 'bg-muted' : 'border border-border bg-card',
          )}
        >
          {message.replyTo && (
            <button
              type="button"
              className="block max-w-full cursor-pointer truncate border-l-2 border-primary pl-2 text-left text-xs text-muted-foreground"
              onClick={() =>
                document
                  .getElementById(`wa-${message.replyTo!.id}`)
                  ?.scrollIntoView({ block: 'center', behavior: 'smooth' })
              }
            >
              {message.replyTo.direction === 'OUT' ? 'Escritório: ' : 'Cliente: '}
              {message.replyTo.preview}
            </button>
          )}
          {message.revoked && <p className="m-0 text-muted-foreground italic">Mensagem apagada</p>}
          {message.media && <Media message={message} conversationId={conversationId} />}
          {message.type === 'location' && message.payload?.latitude !== undefined && (
            <a
              href={`https://www.google.com/maps?q=${message.payload.latitude},${message.payload.longitude}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2"
            >
              <Icon name="map-marker-alt" aria-hidden /> Ver no mapa
            </a>
          )}
          {message.type === 'contacts' &&
            message.payload?.contacts?.map((c, n) => (
              <p key={n} className="m-0">
                <strong>{c.name || 'Contato'}</strong>
                {c.phones.length > 0 && ` · ${c.phones.join(', ')}`}
              </p>
            ))}
          {message.type === 'unsupported' && !message.revoked && (
            <p className="m-0 text-muted-foreground">Esta mensagem só abre no WhatsApp do celular.</p>
          )}
          {message.body && message.type !== 'contacts' && <FormattedText text={message.body} />}
          {(message.type === 'voice' || message.type === 'audio') && (
            <Transcript
              message={message}
              conversationId={conversationId}
              available={transcription && !secrecy}
            />
          )}
        </div>
        {!message.revoked && menu.some((i) => !i.hidden) && (
          <Dropdown
            align={mine ? 'end' : 'start'}
            trigger={(p) => (
              <IconButton
                {...p}
                label="Opções da mensagem"
                variant="ghost"
                size="icon-xs"
                className="opacity-0 group-focus-within/message:opacity-100 group-hover/message:opacity-100 aria-expanded:opacity-100 pointer-coarse:opacity-100"
              >
                <Icon name="ellipsis-v" />
              </IconButton>
            )}
            items={menu}
          />
        )}
      </div>
      <span className="flex flex-wrap items-center gap-1.5 px-1 text-xs text-muted-foreground">
        {reactions.length > 0 && <span aria-label="Reações">{reactions.join(' ')}</span>}
        {message.edited && <span>Editada</span>}
        <time dateTime={message.sentAt}>{hour(message.sentAt)}</time>
        {sent && status && (
          <span className={cn('flex items-center gap-1', status.className)} title={status.label}>
            <Icon name={STATUS_ICON[sent]} size="xs" aria-hidden />
            {sent === 'FAILED' || sent === 'UNCONFIRMED' ? (
              status.label
            ) : (
              <span className="sr-only">{status.label}</span>
            )}
          </span>
        )}
      </span>
      {mine && message.error && (
        <p className="m-0 max-w-80 px-1 text-right text-xs text-muted-foreground">{message.error}</p>
      )}
    </div>
  );
}
