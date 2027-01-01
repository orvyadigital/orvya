import { useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Avatar, Button, Checkbox, Dropdown, Icon, IconButton, useToast, type MenuItem } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { Spinner } from '@orvya/ui/shadcn/spinner';
import { canViewDocument } from '@/components/document-viewer';
import { api, errorMessage } from '@/lib/api';
import { keys, type Message } from './api';
import { AttachIcon } from './AttachIcon';
import { AudioPlayer } from './AudioPlayer';
import { Bubble } from './Bubble';
import { ContactAvatar, type AvatarOf } from './ContactAvatar';
import { EmojiPicker } from './EmojiPicker';
import { fileSize, hour, MEDIA_LABEL } from './format';
import { FormattedText } from './FormattedText';
import { boxStyle, FileCard, photoBox } from './MediaCards';
import { MessageStatus, STATUS, type SentStatus } from './MessageStatus';
import { hasCover, usePdfCover } from './pdfCover';
import { Quote } from './Quote';
import { ReactionBar, ReactorsList, useReaction } from './Reactions';
import { toneStyle } from './tones';
import { mediaPath, useDownload, useMedia, useSeen } from './useMedia';
import { useIaName } from '@/modules/captain/brand';

function Media({
  message,
  conversationId,
  avatar,
  meta,
  download,
  onView,
}: {
  message: Message;
  conversationId: string;
  avatar: ReactNode;
  download: ReturnType<typeof useDownload>;
  /** Abre o arquivo no visualizador. */
  onView: (message: Message) => void;
  /** No áudio, a hora fica sob as ondas, ao lado da duração. */
  meta: ReactNode;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const media = message.media!;
  const { ref, seen } = useSeen<HTMLDivElement>();
  const [box, setBox] = useState(() => photoBox(0, 0));
  const label = MEDIA_LABEL[message.type] ?? 'Arquivo';
  const picture = message.type === 'image' || message.type === 'sticker';
  const sound = message.type === 'voice' || message.type === 'audio';
  const covered = message.type === 'document' && hasCover(media.name, media.mime, media.size);
  // Vídeo e os demais documentos só são baixados no clique; foto, áudio e PDF pequeno, quando chegam perto da tela.
  const file = useMedia(
    media.status === 'READY' ? mediaPath(message.id) : null,
    (picture || sound || covered) && seen,
  );
  const cover = usePdfCover(covered ? file.blob : null, 330);
  const retry = useMutation({
    mutationFn: () => api.post(`/whatsapp/messages/${message.id}/media/retry`),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.messages(conversationId) }),
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (media.status === 'EXPIRED')
    return (
      <p className="m-0 text-sm text-muted-foreground">
        {/* `media`: mídia do histórico com mais de 14 dias, que a Meta não entrega. */}
        {message.type === 'media'
          ? 'Mídia antiga: disponível só no celular.'
          : `${label}: o arquivo não está mais disponível no WhatsApp.`}
      </p>
    );
  if (media.status === 'FAILED')
    return (
      <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {media.onDemand ? `${label} no celular.` : 'Não foi possível baixar o arquivo.'}
        <Button size="sm" variant="outline" loading={retry.isPending} onClick={() => retry.mutate()}>
          {media.onDemand ? 'Baixar' : 'Tentar de novo'}
        </Button>
      </p>
    );
  if (media.status === 'PENDING')
    return (
      <p className="m-0 flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner className="size-3.5" /> Recebendo {label.toLowerCase()}…
      </p>
    );
  if (file.error && !covered)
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
            onClick={() => onView(message)}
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
            file={message.type === 'audio'}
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
    return (
      <button
        type="button"
        onClick={() => onView(message)}
        aria-label={`Ver vídeo${media.size ? ` (${fileSize(media.size)})` : ''}`}
        className="wa-photo cursor-pointer"
        style={boxStyle(box)}
      >
        <span className="wa-video-play">
          <Icon name="play" aria-hidden />
        </span>
        <span aria-hidden className="wa-video-info">
          <Icon name="video" />
          {media.size ? fileSize(media.size) : ''}
        </span>
      </button>
    );

  // Só o que o visualizador não mostra é baixado direto.
  const viewable = canViewDocument(media.name, media.mime);
  return (
    <div ref={ref}>
      <button
        type="button"
        aria-label={`${viewable ? 'Abrir' : 'Baixar'} ${media.name ?? label}`}
        disabled={download.isPending}
        onClick={() => (viewable ? onView(message) : download.mutate())}
        className="wa-doc"
      >
        <FileCard
          name={media.name ?? label}
          size={media.size}
          cover={covered && !file.error && !cover.failed ? cover : undefined}
          loading={download.isPending}
        />
      </button>
    </div>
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
    <p className="m-0 text-xs">
      <Button variant="link" size="inline" loading={ask.isPending} onClick={() => ask.mutate()}>
        {message.transcriptStatus === 'FAILED' ? 'Tentar transcrever de novo' : 'Transcrever'}
      </Button>
    </p>
  );
}

/** Hora e situação, no canto de baixo do balão. */
function Meta({ message, status }: { message: Message; status: SentStatus | null }) {
  return (
    <>
      {message.edited && <span>Editada</span>}
      <time dateTime={message.sentAt}>{hour(message.sentAt)}</time>
      {status && <MessageStatus status={status} />}
    </>
  );
}

/** Leva à mensagem e a destaca por um instante. */
export function showMessage(id: string) {
  const row = document.getElementById(`wa-${id}`);
  row?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  row?.animate?.([{ backgroundColor: 'var(--accent)' }, { backgroundColor: 'transparent' }], {
    duration: 1800,
    easing: 'ease-in',
  });
}

/** Uma mensagem: a do cliente à esquerda, a do escritório à direita. */
export function MessageBubble({
  message,
  conversationId,
  contact,
  contactName,
  first,
  last = first,
  transcription,
  secrecy,
  canReact,
  picking,
  onView,
  onReply,
  onForward,
  onContextMenu,
  onSaveQuickReply,
  onCreateTask,
  onReceipts,
  onPrivate,
}: {
  message: Message;
  conversationId: string;
  contact: AvatarOf;
  contactName: string;
  /** Começa uma sequência: leva o nome de quem respondeu. */
  first: boolean;
  /** Termina a sequência: leva o avatar. */
  last?: boolean;
  transcription: boolean;
  /** Processo em segredo de justiça: o áudio não sai para a transcrição. */
  secrecy: boolean;
  /** Conversa em que dá para enviar agora: a reação segue a mesma regra. */
  canReact: boolean;
  /** Escolhendo mensagens para encaminhar: a linha inteira marca. */
  picking?: { on: boolean; disabled: boolean; onToggle: () => void };
  /** Abre a foto, o vídeo ou o documento no visualizador. */
  onView: (message: Message) => void;
  onReply?: (message: Message) => void;
  onForward?: (message: Message) => void;
  /** Botão direito no balão: as mesmas opções da seta, no ponto do clique. */
  onContextMenu: (event: MouseEvent<HTMLElement>, key: string, items: () => MenuItem[]) => void;
  onSaveQuickReply?: (body: string) => void;
  /** Tarefa nova com o texto da mensagem nas observações. */
  onCreateTask?: (text: string) => void;
  /** Em grupo: quem leu e quem recebeu. */
  onReceipts?: () => void;
  /** Em grupo: abre a conversa só com quem escreveu. */
  onPrivate?: () => void;
}) {
  const ia = useIaName();
  const toast = useToast();
  const anchor = useRef<HTMLSpanElement>(null);
  const [reacting, setReacting] = useState<'bar' | 'all' | null>(null);
  const react = useReaction(message, conversationId);
  const download = useDownload(message);
  const mine = message.direction === 'OUT';
  const status = mine && !message.revoked && message.status !== 'RECEIVED' ? message.status : null;
  const from =
    message.origin === 'AI'
      ? ia
      : message.origin === 'PHONE'
        ? 'Pelo celular'
        : message.origin === 'OFFICE'
          ? message.sentBy
          : (message.author ?? null);
  const group = !!contact.isGroup;
  // Quem escreveu no grupo, no lugar do grupo: o avatar ao lado do balão e o do áudio.
  const author: AvatarOf | null =
    group && !mine && message.authorId
      ? {
          id: message.authorId,
          contact: null,
          profileName: message.author ?? null,
          isGroup: false,
          photoAt: null,
        }
      : null;
  const reactors = message.reactors ?? [];
  const reactionsButton = useRef<HTMLButtonElement>(null);
  const [showReactors, setShowReactors] = useState(false);
  const reactions = reactors.length
    ? reactors.map((x) => x.emoji)
    : Object.values(message.reactions).filter(Boolean);
  const text = message.transcript ?? message.body;
  const ready = message.media?.status === 'READY';
  /** Ainda não chegou ao WhatsApp, até onde se sabe. */
  const unsent = ['SENDING', 'FAILED', 'UNCONFIRMED'].includes(message.status);
  const reactable = canReact && !message.revoked && !unsent;
  const pick = (emoji: string) => {
    setReacting(null);
    react(emoji);
  };
  const menu: MenuItem[] = [
    {
      label: 'Dados da mensagem',
      icon: <Icon name="info-circle" />,
      hidden: !status || !onReceipts || unsent,
      onClick: onReceipts,
    },
    { label: 'Responder', icon: <Icon name="undo" />, hidden: !onReply, onClick: () => onReply?.(message) },
    {
      label: `Conversar com ${message.author ?? 'a pessoa'}`,
      icon: <Icon name="comments" />,
      hidden: !onPrivate,
      onClick: onPrivate,
    },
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
      icon: <Icon name="share-alt" />,
      hidden: !onForward,
      onClick: () => onForward?.(message),
    },
    {
      label: 'Baixar',
      icon: <Icon name="download" />,
      hidden: !ready,
      onClick: () => download.mutate(),
    },
    {
      label: 'Salvar como resposta rápida',
      icon: <Icon name="bolt" />,
      hidden: !mine || !message.body || !onSaveQuickReply,
      onClick: () => onSaveQuickReply?.(message.body ?? ''),
    },
    {
      label: 'Criar tarefa',
      icon: <Icon name="check-square" />,
      hidden: !text || !onCreateTask,
      onClick: () => onCreateTask?.(text ?? ''),
    },
  ];
  const hasMenu = !picking && !message.revoked && menu.some((i) => !i.hidden);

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
  // No alto do balão há foto: a seta é branca, sobre um escurecido. No texto, ela cobre as letras com a cor do balão; sobre
  // cartão, citação ou áudio, não cobre nada e fica sem fundo.
  const headed = (!!from && first) || !!message.payload?.forwarded;
  const tone = headed
    ? 'text'
    : message.replyTo
      ? 'plain'
      : photo || video
        ? 'photo'
        : message.type === 'document' && ready
          ? 'file'
          : message.media || place || message.type === 'contacts'
            ? 'plain'
            : 'text';
  // Sem transcrição, a hora do áudio fica no tocador.
  const audioMeta = sound && ready && !message.transcript;
  const meta = <Meta message={message} status={status} />;
  const end = (
    <span aria-hidden className="wa-meta-space">
      {meta}
    </span>
  );
  // Gravação leva a foto de quem falou; arquivo de áudio, o fone, como no WhatsApp.
  const avatar =
    message.type === 'audio' ? (
      <span className="wa-audio-file">
        <AttachIcon name="audio" />
      </span>
    ) : !mine ? (
      <ContactAvatar conversation={author ?? contact} size="audio" />
    ) : (
      <Avatar
        decorative
        className="size-[55px]"
        fallbackClassName="bg-blue-100 text-lg text-blue-700"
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
      data-last={last || undefined}
      data-group={(group && !mine) || undefined}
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
      {last && !picking && (
        <span aria-hidden className="wa-author">
          {mine ? (
            <Avatar
              decorative
              className="size-6"
              fallbackClassName="bg-blue-100 text-[10px] text-blue-700"
              name={message.sentBy}
              icon={
                message.origin === 'AI' ? (
                  <Icon name="sparkles" className="size-3.5!" />
                ) : message.sentBy ? undefined : (
                  <Icon name="mobile" className="size-3.5!" />
                )
              }
            />
          ) : (
            <ContactAvatar conversation={author ?? contact} size="small" />
          )}
        </span>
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
          <span className="wa-from" data-author={author ? '' : undefined} style={toneStyle(author?.id)}>
            {message.origin === 'AI' && <Icon name="sparkles" size="xs" aria-hidden />}
            {message.origin === 'PHONE' && <Icon name="mobile" size="xs" aria-hidden />}
            <span className="min-w-0 truncate">{from}</span>
            {author && message.authorPhone && <span className="wa-from-phone">{message.authorPhone}</span>}
          </span>
        )}
        {message.payload?.forwarded && !message.revoked && (
          <span className="wa-from italic">
            <Icon name="share-alt" size="xs" aria-hidden />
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
          <Media
            message={message}
            conversationId={conversationId}
            avatar={avatar}
            meta={audioMeta && meta}
            download={download}
            onView={onView}
          />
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
              <Avatar
                decorative
                className="size-12"
                fallbackClassName="bg-blue-100 text-sm text-blue-700"
                name={c.name || null}
              />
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
        {body && (
          <p className="wa-text">
            <FormattedText text={body} mentions={message.mentions} />
            {/* A cópia invisível da hora, que guarda o lugar dela na última linha. */}
            {end}
          </p>
        )}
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
                data-tone={tone}
              >
                <Icon name="ellipsis-h" />
              </IconButton>
            )}
            items={menu}
          />
        )}
        {/* Ao lado do balão: encaminhar, sempre à vista na foto, no vídeo e no documento, e reagir, com o mouse na linha. */}
        {!picking && (reactable || (filled && onForward)) && (
          <span className="wa-side">
            {filled && onForward && (
              <IconButton
                label="Encaminhar"
                size="icon-xs"
                className="no-fill wa-mini-button"
                onClick={() => onForward(message)}
              >
                <Icon name="share-alt" />
              </IconButton>
            )}
            {reactable && (
              <span ref={anchor} className="wa-react">
                <IconButton
                  label="Reagir"
                  size="icon-xs"
                  className="no-fill wa-mini-button"
                  aria-expanded={!!reacting}
                  onClick={() => setReacting(reacting ? null : 'bar')}
                >
                  <Icon name="smile" />
                </IconButton>
              </span>
            )}
          </span>
        )}
      </Bubble>
      {reactions.length > 0 && (
        <button
          ref={reactionsButton}
          type="button"
          disabled={(!reactable && !reactors.length) || !!picking}
          aria-label={`Reações: ${(reactors.length
            ? reactors.map((x) => `${x.name} ${x.emoji}`)
            : [
                message.reactions.in && `${contactName} ${message.reactions.in}`,
                message.reactions.out && `escritório ${message.reactions.out}`,
              ]
          )
            .filter(Boolean)
            .join(', ')}`}
          className="wa-reactions"
          onClick={() => (reactors.length ? setShowReactors(true) : setReacting('bar'))}
        >
          {[...new Set(reactions)].join('')}
          {reactions.length > new Set(reactions).size && <span className="wa-count">{reactions.length}</span>}
        </button>
      )}
      {showReactors && (
        <ReactorsList
          anchor={reactionsButton}
          reactors={reactors}
          align={mine ? 'end' : 'start'}
          onClose={() => setShowReactors(false)}
          onRemove={reactable ? () => pick(message.reactions.out ?? '') : undefined}
        />
      )}
      {reacting === 'bar' && (
        <ReactionBar
          anchor={anchor}
          current={message.reactions.out}
          align={mine ? 'end' : 'start'}
          onClose={() => setReacting((now) => (now === 'bar' ? null : now))}
          onPick={pick}
          onMore={() => setReacting('all')}
        />
      )}
      {reacting === 'all' && (
        <EmojiPicker anchor={anchor} open onClose={() => setReacting(null)} onPick={pick} />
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
