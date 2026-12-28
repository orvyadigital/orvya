import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Avatar,
  Button,
  Checkbox,
  Dropdown,
  Icon,
  IconButton,
  Modal,
  useToast,
  type MenuItem,
  Tooltip,
} from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import { Spinner } from '@orvya/ui/shadcn/spinner';
import { api, errorMessage } from '@/lib/api';
import { keys, type Message } from './api';
import { AudioPlayer } from './AudioPlayer';
import { Bubble } from './Bubble';
import { ContactAvatar, type AvatarOf } from './ContactAvatar';
import { EmojiPicker } from './EmojiPicker';
import { fileSize, formatText, hour, MEDIA_LABEL } from './format';
import { boxStyle, FileCard, photoBox } from './MediaCards';
import { Quote } from './Quote';
import { ReactionBar, useReaction } from './Reactions';
import { useMedia, useSeen } from './useMedia';

type SentStatus = Exclude<Message['status'], 'RECEIVED'>;
const STATUS_ICON: Record<SentStatus, IconName> = {
  SENDING: 'clock',
  SENT: 'check',
  DELIVERED: 'check-double',
  READ: 'check-double',
  PLAYED: 'check-double',
  FAILED: 'exclamation-circle',
  UNCONFIRMED: 'question-circle',
};
const STATUS: Record<SentStatus, { label: string; className?: string }> = {
  SENDING: { label: 'Enviando' },
  SENT: { label: 'Enviada' },
  DELIVERED: { label: 'Entregue' },
  READ: { label: 'Lida', className: 'text-primary' },
  PLAYED: { label: 'Ouvida', className: 'text-primary' },
  FAILED: { label: 'Não enviada', className: 'text-destructive' },
  UNCONFIRMED: { label: 'Envio não confirmado', className: 'text-warning' },
};

/** `end`: a cópia invisível da hora, que guarda o lugar dela na última linha. */
function FormattedText({ text, end }: { text: string; end?: ReactNode }) {
  return (
    <p className="wa-text">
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
      {end}
    </p>
  );
}

function Media({
  message,
  conversationId,
  avatar,
  meta,
}: {
  message: Message;
  conversationId: string;
  avatar: ReactNode;
  /** No áudio, a hora fica sob as ondas, ao lado da duração. */
  meta: ReactNode;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const media = message.media!;
  const { ref, seen } = useSeen<HTMLDivElement>();
  const [open, setOpen] = useState(false);
  const [wanted, setWanted] = useState(false);
  const [box, setBox] = useState(() => photoBox(0, 0));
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
        {/* `media`: mídia do histórico com mais de 14 dias, que a Meta não entrega. */}
        {message.type === 'media'
          ? 'Mídia antiga: disponível só no celular.'
          : `${label}: o arquivo não está mais disponível na Meta.`}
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
        {meta && <span className="wa-meta static! ml-auto">{meta}</span>}
      </p>
    );

  if (picture)
    return (
      <div ref={ref}>
        {file.url ? (
          <button
            type="button"
            className={cn('cursor-zoom-in', message.type === 'sticker' ? 'block' : 'wa-photo')}
            style={message.type === 'sticker' ? undefined : boxStyle(box)}
            aria-label={`Ampliar ${label.toLowerCase()}`}
            onClick={() => setOpen(true)}
          >
            <img
              src={file.url}
              alt={message.body || label}
              className={message.type === 'sticker' ? 'block size-[190px] object-contain' : undefined}
              onLoad={(e) => setBox(photoBox(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight))}
            />
          </button>
        ) : (
          <div className="wa-photo flex! items-center justify-center" style={boxStyle(box)}>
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
      <div ref={ref} className="wa-audio" data-side={message.direction === 'IN' ? 'in' : 'out'}>
        {file.url ? (
          <AudioPlayer
            url={file.url}
            blob={file.blob}
            label={label}
            avatar={avatar}
            avatarEnd={message.direction === 'IN'}
          />
        ) : (
          <div className="flex h-full items-center gap-2 text-sm text-muted-foreground">
            <Spinner className="size-3.5" /> {label}
          </div>
        )}
        {meta && <span className="wa-meta">{meta}</span>}
      </div>
    );

  if (message.type === 'video')
    return file.url ? (
      <video controls autoPlay src={file.url} className="wa-video" aria-label={label} />
    ) : (
      <button
        type="button"
        disabled={file.loading}
        onClick={() => setWanted(true)}
        aria-label={`Ver vídeo${media.size ? ` (${fileSize(media.size)})` : ''}`}
        className="wa-photo cursor-pointer"
        style={boxStyle(box)}
      >
        <span className="wa-video-play">{file.loading ? <Spinner /> : <Icon name="play" aria-hidden />}</span>
        <span aria-hidden className="wa-video-info">
          <Icon name="video" />
          {media.size ? fileSize(media.size) : ''}
        </span>
      </button>
    );

  return (
    <button type="button" disabled={download.isPending} onClick={() => download.mutate()} className="wa-file">
      <FileCard
        name={media.name ?? label}
        size={media.size}
        end={
          <span className="wa-round">
            {download.isPending ? (
              <Spinner className="size-3.5" />
            ) : (
              <Icon name="download" size="sm" aria-label="Baixar" />
            )}
          </span>
        }
      />
    </button>
  );
}

function Transcript({
  message,
  conversationId,
  available,
  end,
}: {
  message: Message;
  conversationId: string;
  available: boolean;
  end: ReactNode;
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
      <p className="wa-text text-muted-foreground">
        <span className="sr-only">Transcrição: </span>
        {message.transcript}
        {end}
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

/** Hora e situação, no canto de baixo do balão. */
function Meta({ message, status }: { message: Message; status: SentStatus | null }) {
  return (
    <>
      {message.edited && <span>Editada</span>}
      <time dateTime={message.sentAt}>{hour(message.sentAt)}</time>
      {status && (
        <>
          <Tooltip content={STATUS[status].label}>
            <span aria-hidden className={cn('flex', STATUS[status].className)}>
              <Icon name={STATUS_ICON[status]} size="xs" />
            </span>
          </Tooltip>
          <span className="sr-only">{STATUS[status].label}</span>
        </>
      )}
    </>
  );
}

/** Leva à mensagem citada e a destaca por um instante. */
function showMessage(id: string) {
  const row = document.getElementById(`wa-${id}`);
  row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  row?.animate?.([{ backgroundColor: 'var(--accent)' }, { backgroundColor: 'transparent' }], {
    duration: 1800,
    easing: 'ease-in',
  });
}

/** Uma mensagem, no layout do WhatsApp Web: a do cliente à esquerda, a do escritório à direita. */
export function MessageBubble({
  message,
  conversationId,
  contact,
  contactName,
  first,
  transcription,
  secrecy,
  canReact,
  picking,
  onReply,
  onForward,
  onContextMenu,
  onSaveQuickReply,
}: {
  message: Message;
  conversationId: string;
  contact: AvatarOf;
  contactName: string;
  /** Começa uma sequência: leva a ponta do balão e o nome de quem respondeu. */
  first: boolean;
  transcription: boolean;
  /** Processo em segredo de justiça: o áudio não sai para a transcrição. */
  secrecy: boolean;
  /** Conversa em que dá para enviar agora: a reação segue a mesma regra. */
  canReact: boolean;
  /** Escolhendo mensagens para encaminhar: a linha inteira marca. */
  picking?: { on: boolean; disabled: boolean; onToggle: () => void };
  onReply?: (message: Message) => void;
  onForward?: (message: Message) => void;
  /** Botão direito no balão: as mesmas opções da seta, no ponto do clique. */
  onContextMenu: (event: MouseEvent<HTMLElement>, key: string, items: () => MenuItem[]) => void;
  onSaveQuickReply?: (body: string) => void;
}) {
  const toast = useToast();
  const anchor = useRef<HTMLSpanElement>(null);
  const [reacting, setReacting] = useState<'bar' | 'all' | null>(null);
  const react = useReaction(message, conversationId);
  const mine = message.direction === 'OUT';
  const status = mine && !message.revoked && message.status !== 'RECEIVED' ? message.status : null;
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
  const reactable =
    canReact && !message.revoked && !['SENDING', 'FAILED', 'UNCONFIRMED'].includes(message.status);
  const pick = (emoji: string) => {
    setReacting(null);
    react(emoji);
  };
  const menu: MenuItem[] = [
    { label: 'Responder', icon: <Icon name="undo" />, hidden: !onReply, onClick: () => onReply?.(message) },
    { label: 'Reagir', icon: <Icon name="smile" />, hidden: !reactable, onClick: () => setReacting('bar') },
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
      label: 'Encaminhar',
      icon: <Icon name="undo" className="-scale-x-100" />,
      hidden: !onForward,
      onClick: () => onForward?.(message),
    },
    {
      label: 'Salvar como resposta rápida',
      icon: <Icon name="bolt" />,
      hidden: !mine || !message.body || !onSaveQuickReply,
      onClick: () => onSaveQuickReply?.(message.body ?? ''),
    },
  ];
  const hasMenu = !picking && !message.revoked && menu.some((i) => !i.hidden);

  const ready = message.media?.status === 'READY';
  const sound = message.type === 'voice' || message.type === 'audio';
  const sticker = message.type === 'sticker' && ready;
  const photo = message.type === 'image' && ready;
  const filled = photo || (ready && !sound && !sticker);
  const unsupported = message.type === 'unsupported' && !message.revoked;
  const body = message.type !== 'contacts' && message.body ? message.body : null;
  // Onde a hora entra: na última linha do texto, por cima da foto sem legenda, ao lado da duração do áudio ou numa linha dela.
  const inText = !!body || message.revoked || unsupported || (sound && !!message.transcript);
  const video = message.type === 'video' && ready;
  const over = (photo || video) && !body;
  const place = message.type === 'location' && !message.revoked && message.payload?.latitude !== undefined;
  // Sem transcrição, a hora do áudio fica no tocador.
  const audioMeta = sound && ready && !message.transcript;
  const meta = <Meta message={message} status={status} />;
  const end = (
    <span aria-hidden className="wa-meta-space">
      {meta}
    </span>
  );
  const avatar = !mine ? (
    <ContactAvatar conversation={contact} size="audio" />
  ) : (
    <Avatar
      decorative
      className="size-[55px]"
      fallbackClassName="text-lg"
      name={message.sentBy}
      icon={
        message.origin === 'AI' ? (
          <Icon name="sparkles" />
        ) : message.sentBy ? undefined : (
          <Icon name="mobile" />
        )
      }
    />
  );
  return (
    <div
      id={`wa-${message.id}`}
      className="wa-row"
      data-side={mine ? 'out' : 'in'}
      data-first={first || undefined}
      data-picking={!!picking || undefined}
      data-picked={picking?.on || undefined}
      data-open={!!reacting || undefined}
      // Dois cliques ao lado do balão respondem, como no WhatsApp; no texto, selecionam a palavra.
      onDoubleClick={(e) => e.target === e.currentTarget && !picking && onReply?.(message)}
    >
      {picking && (
        <label className="wa-pick">
          <Checkbox
            checked={picking.on}
            disabled={picking.disabled}
            onCheckedChange={picking.onToggle}
            aria-label={`Escolher mensagem das ${hour(message.sentAt)}`}
          />
        </label>
      )}
      <Bubble
        mine={mine}
        first={first}
        media={filled || place}
        photo={photo}
        sound={sound && ready}
        bare={sticker}
        over={over}
        line={!inText && !over && !(sound && ready)}
        menu={hasMenu}
        onContextMenu={hasMenu ? (e) => onContextMenu(e, message.id, () => menu) : undefined}
      >
        {from && first && (
          <span className="wa-from">
            {message.origin === 'AI' && <Icon name="sparkles" size="xs" aria-hidden />}
            {message.origin === 'PHONE' && <Icon name="mobile" size="xs" aria-hidden />}
            {from}
          </span>
        )}
        {message.payload?.forwarded && !message.revoked && (
          <span className="wa-from italic">
            <Icon name="undo" size="xs" className="-scale-x-100" aria-hidden />
            Encaminhada
          </span>
        )}
        {message.replyTo && (
          <button type="button" className="wa-quote" onClick={() => showMessage(message.replyTo!.id)}>
            <Quote quoted={message.replyTo} contactName={contactName} />
          </button>
        )}
        {message.revoked && (
          <p className="wa-text text-muted-foreground italic">
            <Icon name="ban" size="sm" className="mr-1 inline-flex align-[-2px]" aria-hidden />
            Mensagem apagada
            {end}
          </p>
        )}
        {message.media && (
          <Media message={message} conversationId={conversationId} avatar={avatar} meta={audioMeta && meta} />
        )}
        {place && (
          <a
            href={`https://www.google.com/maps?q=${message.payload!.latitude},${message.payload!.longitude}`}
            target="_blank"
            rel="noopener noreferrer"
            className="wa-file items-center!"
          >
            <span className="wa-round">
              <Icon name="map-marker-alt" aria-hidden />
            </span>
            Ver no mapa
          </a>
        )}
        {message.type === 'contacts' &&
          message.payload?.contacts?.map((c, n) => (
            <div key={n} className="wa-contact">
              <Avatar decorative className="size-12" name={c.name || null} />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="block font-semibold">{c.name || 'Contato'}</span>
                {c.phones.length > 0 && (
                  <span className="block text-muted-foreground">{c.phones.join(', ')}</span>
                )}
              </span>
            </div>
          ))}
        {unsupported && (
          <p className="wa-text text-muted-foreground italic">
            Esta mensagem só abre no WhatsApp do celular.
            {!body && end}
          </p>
        )}
        {body && <FormattedText text={body} end={end} />}
        {sound && (
          <Transcript
            message={message}
            conversationId={conversationId}
            available={transcription && !secrecy}
            end={end}
          />
        )}
        {!audioMeta && <span className="wa-meta">{meta}</span>}
        {hasMenu && (
          <Dropdown
            align={mine ? 'end' : 'start'}
            trigger={(p) => (
              <IconButton
                {...p}
                label="Opções da mensagem"
                variant="ghost"
                size="icon-xs"
                className="no-fill wa-menu"
              >
                <Icon name="angle-down" />
              </IconButton>
            )}
            items={menu}
          />
        )}
        {reactable && !picking && (
          <span ref={anchor} className="wa-react">
            <Tooltip content="Reagir">
              <button
                type="button"
                aria-label="Reagir"
                aria-expanded={!!reacting}
                onClick={() => setReacting(reacting ? null : 'bar')}
              >
                <Icon name="smile" aria-hidden />
              </button>
            </Tooltip>
          </span>
        )}
      </Bubble>
      {reactions.length > 0 && (
        <button
          type="button"
          disabled={!reactable || !!picking}
          aria-label={`Reações: ${[
            message.reactions.in && `${contactName} ${message.reactions.in}`,
            message.reactions.out && `escritório ${message.reactions.out}`,
          ]
            .filter(Boolean)
            .join(', ')}`}
          className="wa-reactions"
          onClick={() => setReacting('bar')}
        >
          {[...new Set(reactions)].join('')}
          {reactions.length > new Set(reactions).size && <span className="wa-count">{reactions.length}</span>}
        </button>
      )}
      {reacting === 'bar' && (
        <ReactionBar
          anchor={anchor}
          open
          current={message.reactions.out}
          align={mine ? 'end' : 'start'}
          onClose={() => setReacting((now) => (now === 'bar' ? null : now))}
          onPick={pick}
          onMore={() => setReacting('all')}
        />
      )}
      {reacting === 'all' && (
        <EmojiPicker
          anchor={anchor}
          open={reacting === 'all'}
          onClose={() => setReacting(null)}
          onPick={pick}
        />
      )}
      {status && (status === 'FAILED' || status === 'UNCONFIRMED') && (
        <p className={cn('m-0 max-w-80 px-1 pt-1 text-right text-xs', STATUS[status].className)}>
          {STATUS[status].label}
        </p>
      )}
      {mine && message.error && (
        <p className="m-0 max-w-80 px-1 text-right text-xs text-muted-foreground">{message.error}</p>
      )}
    </div>
  );
}
