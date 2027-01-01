import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Button, Icon, IconButton, Modal, Spinner, useToast } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import { DocxDocument } from '@/components/document-viewer/DocxDocument';
import { PdfDocument } from '@/components/document-viewer/PdfDocument';
import { printPdf } from '@/components/document-viewer/pdf';
import { kindOf, type Kind } from '@/components/document-viewer/viewerStore';
import { errorMessage } from '@/lib/api';
import type { Message } from './api';
import { ContactAvatar, type AvatarOf } from './ContactAvatar';
import { dayTitle, hour, MEDIA_LABEL } from './format';
import { mediaPath, useDownload, useMedia, useSeen } from './useMedia';
import { useIaName } from '@/modules/captain/brand';

const inGallery = (m: Message) =>
  (m.type === 'image' || m.type === 'video') && m.media?.status === 'READY' && !m.revoked;

const ZOOM = [1, 1.5, 2, 3, 4];

/**
 * Visualizador da conversa, no layout do WhatsApp Web: quem mandou e quando, as ações no alto e o arquivo na tela inteira.
 * O clique fora da foto ou do vídeo fecha e volta à conversa (31/12/2026, pedido do dono).
 * Fotos e vídeos passam de um para o outro, com as miniaturas embaixo; PDF e Word abrem com as páginas e o zoom do app.
 */
export function MediaViewer({
  messages,
  openId,
  conversation,
  contactName,
  onClose,
  onShow,
  onReply,
  onForward,
}: {
  /** As mensagens carregadas na conversa, na ordem dela. */
  messages: Message[];
  openId: string;
  conversation: AvatarOf;
  contactName: string;
  onClose: () => void;
  /** Leva à mensagem, na conversa. */
  onShow: (message: Message) => void;
  onReply?: (message: Message) => void;
  onForward?: (message: Message) => void;
}) {
  const ia = useIaName();
  const [id, setId] = useState(openId);
  const [zoom, setZoom] = useState(1);
  const [printable, setPrintable] = useState<Blob | null>(null);
  const [printing, setPrinting] = useState(false);
  const toast = useToast();
  const found = messages.find((m) => m.id === id && m.media && !m.revoked);
  // Apagada enquanto estava aberta: nada mais para mostrar.
  useEffect(() => {
    if (!found) onClose();
  }, [found, onClose]);

  const gallery = found && inGallery(found) ? messages.filter(inGallery) : [];
  const at = gallery.findIndex((m) => m.id === id);
  const go = (next: Message | undefined) => {
    if (!next) return;
    setId(next.id);
    setZoom(1);
  };
  const step = useRef<(by: 1 | -1) => void>(() => {});
  step.current = (by) => go(gallery[at + by]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // No vídeo, as setas avançam e voltam o próprio vídeo.
      if (e.target instanceof HTMLVideoElement || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowLeft') step.current(-1);
      if (e.key === 'ArrowRight') step.current(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const download = useDownload(found ?? { id, media: null });
  if (!found) return null;
  const m = found;
  const mine = m.direction === 'OUT';
  const name = m.media?.name ?? MEDIA_LABEL[m.type] ?? 'Arquivo';
  const who = mine ? (m.origin === 'AI' ? ia : (m.sentBy ?? 'Escritório')) : (m.author ?? contactName);
  const picture = m.type === 'image' || m.type === 'sticker';
  const zoomBy = (by: 1 | -1) =>
    setZoom(ZOOM[Math.max(0, Math.min(ZOOM.length - 1, ZOOM.indexOf(zoom) + by))]);
  const print = async () => {
    if (!printable || printing) return;
    setPrinting(true);
    try {
      await printPdf(printable);
    } catch (e) {
      toast.error('Não foi possível imprimir o PDF.', { description: errorMessage(e) });
    } finally {
      setPrinting(false);
    }
  };
  /** O clique na área vazia em volta da foto ou do vídeo volta à conversa; o que termina de selecionar a legenda, não. */
  const closeOutside = ({ target }: MouseEvent) => {
    if ((target as HTMLElement).hasAttribute('data-viewer-empty') && !window.getSelection()?.toString())
      onClose();
  };
  const action = (label: string, icon: IconName, onClick: () => void, extra?: object) => (
    <IconButton label={label} variant="ghost" onClick={onClick} {...extra}>
      <Icon name={icon} />
    </IconButton>
  );

  return (
    <Modal
      open
      placement="screen"
      className="wa-chat wa-viewer"
      ariaLabel={`${name}, de ${who}`}
      smallTitle
      unpadded
      onClose={onClose}
      title={
        <span className="flex min-w-0 items-center gap-3">
          <ContactAvatar conversation={conversation} size="list" />
          <span className="flex min-w-0 flex-col font-normal">
            <span className="truncate text-sm leading-5 font-medium">
              {who}
              {m.type === 'document' && ` · ${name}`}
            </span>
            <span className="truncate text-[13px] leading-5 text-muted-foreground">
              {dayTitle(m.sentAt)} às {hour(m.sentAt)}
              {m.type === 'document' && m.body && ` • ${m.body}`}
            </span>
          </span>
        </span>
      }
      headerActions={
        <>
          {picture && (
            <>
              {action('Diminuir o zoom', 'search-minus', () => zoomBy(-1), {
                disabled: zoom === ZOOM[0],
                className: 'max-md:hidden',
              })}
              {action('Aumentar o zoom', 'expand', () => zoomBy(1), {
                disabled: zoom === ZOOM[ZOOM.length - 1],
                className: 'max-md:hidden',
              })}
            </>
          )}
          {action('Ir para a mensagem', 'comments', () => onShow(m), { className: 'max-md:hidden' })}
          {onReply && action('Responder', 'undo', () => onReply(m))}
          {onForward && action('Encaminhar', 'share-alt', () => onForward(m))}
          {printable &&
            action('Imprimir', 'print', () => void print(), {
              loading: printing,
              className: 'max-md:hidden',
            })}
          {action('Baixar', 'download', () => download.mutate(), { loading: download.isPending })}
        </>
      }
    >
      <div data-document-viewer className="flex h-full min-h-0 flex-col" onClick={closeOutside}>
        <div data-viewer-empty className="relative min-h-0 flex-1">
          <Stage
            key={m.id}
            message={m}
            name={name}
            zoom={zoom}
            onZoom={setZoom}
            onPrintable={setPrintable}
            onDownload={() => download.mutate()}
            onEscape={onClose}
          />
          {gallery.length > 1 && (
            <>
              <IconButton
                label="Anterior"
                variant="ghost"
                className="no-fill wa-tool wa-viewer-step left-3 md:left-14"
                disabled={at === 0}
                onClick={() => step.current(-1)}
              >
                <Icon name="angle-left" />
              </IconButton>
              <IconButton
                label="Próxima"
                variant="ghost"
                className="no-fill wa-tool wa-viewer-step right-3 md:right-14"
                disabled={at === gallery.length - 1}
                onClick={() => step.current(1)}
              >
                <Icon name="angle-right" />
              </IconButton>
            </>
          )}
        </div>
        {inGallery(m) && m.body && (
          <p data-viewer-empty className="wa-viewer-caption">
            <span>{m.body}</span>
          </p>
        )}
        {gallery.length > 1 && (
          <ul aria-label="Fotos e vídeos da conversa" className="wa-viewer-strip">
            {gallery.map((g) => (
              <Thumb key={g.id} message={g} current={g.id === id} onClick={() => go(g)} />
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="m-0 text-base">{title}</p>
      {children}
    </div>
  );
}

function Stage({
  message: m,
  name,
  zoom,
  onZoom,
  onPrintable,
  onDownload,
  onEscape,
}: {
  message: Message;
  name: string;
  zoom: number;
  onZoom: (zoom: number) => void;
  onPrintable: (blob: Blob | null) => void;
  onDownload: () => void;
  onEscape: () => void;
}) {
  const file = useMedia(mediaPath(m.id));
  const [kind, setKind] = useState<Kind | null>(null);
  const [failed, setFailed] = useState(false);
  const { blob } = file;
  const isDocument = m.type === 'document';
  useEffect(() => {
    if (!blob || !isDocument) return;
    let closed = false;
    void kindOf(blob, name, blob.type || m.media?.mime).then(
      (found) => {
        if (closed) return;
        setKind(found);
        onPrintable(found === 'pdf' ? blob : null);
      },
      // Sem conseguir ler o arquivo, resta baixar.
      () => {
        if (!closed) setFailed(true);
      },
    );
    return () => {
      closed = true;
      onPrintable(null);
    };
  }, [blob, isDocument, name, m.media?.mime, onPrintable]);

  if (file.error)
    return (
      <Notice title="Não foi possível abrir o arquivo.">
        <Button variant="outline" onClick={() => void file.refetch()}>
          Tentar de novo
        </Button>
      </Notice>
    );
  if (failed || kind === 'other')
    return (
      <Notice title="Prévia indisponível">
        <Button icon={<Icon name="download" />} onClick={onDownload}>
          Baixar
        </Button>
      </Notice>
    );
  if (!file.url || !blob || (isDocument && !kind))
    return (
      <div className="absolute inset-0 flex items-center justify-center">
        <Spinner label="Carregando o arquivo…" />
      </div>
    );
  if (kind === 'pdf') return <PdfDocument blob={blob} label={name} onFailed={() => setFailed(true)} />;
  if (kind === 'docx')
    return <DocxDocument blob={blob} label={name} onFailed={() => setFailed(true)} onEscape={onEscape} />;
  if (m.type === 'video')
    return (
      <video
        controls
        autoPlay
        src={file.url}
        aria-label={m.body || name}
        className="absolute inset-0 m-auto max-h-full max-w-full p-4"
        onError={() => setFailed(true)}
      />
    );
  return (
    <Picture
      url={file.url}
      alt={m.body || name}
      zoom={zoom}
      onZoom={onZoom}
      onFailed={() => setFailed(true)}
    />
  );
}

/** Foto inteira na tela. O clique aproxima e volta; aproximada, rola para os lados. */
function Picture({
  url,
  alt,
  zoom,
  onZoom,
  onFailed,
}: {
  url: string;
  alt: string;
  zoom: number;
  onZoom: (zoom: number) => void;
  onFailed: () => void;
}) {
  const img = useRef<HTMLImageElement>(null);
  /** Largura da foto inteira na tela: a base do zoom. */
  const fit = useRef(0);
  useLayoutEffect(() => {
    if (zoom === 1) fit.current = img.current?.clientWidth ?? 0;
  }, [zoom]);
  const close = zoom > 1 && fit.current > 0;
  return (
    <div data-viewer-empty className="absolute inset-0 flex overflow-auto p-4">
      <img
        ref={img}
        src={url}
        alt={alt}
        onLoad={(e) => {
          if (zoom === 1) fit.current = e.currentTarget.clientWidth;
        }}
        onError={onFailed}
        onClick={() => onZoom(zoom > 1 ? 1 : 2)}
        className={cn(
          'm-auto block',
          close
            ? 'max-w-none shrink-0 cursor-zoom-out'
            : 'max-h-full max-w-full cursor-zoom-in object-contain',
        )}
        style={close ? { width: fit.current * zoom } : undefined}
      />
    </div>
  );
}

function Thumb({ message, current, onClick }: { message: Message; current: boolean; onClick: () => void }) {
  const { ref, seen } = useSeen<HTMLLIElement>();
  const picture = message.type === 'image';
  const file = useMedia(mediaPath(message.id), picture && seen);
  useEffect(() => {
    if (current) ref.current?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
  }, [current, ref]);
  return (
    <li ref={ref} className="flex shrink-0">
      <button
        type="button"
        aria-current={current || undefined}
        aria-label={`${MEDIA_LABEL[message.type]}, ${dayTitle(message.sentAt)} às ${hour(message.sentAt)}`}
        onClick={onClick}
      >
        {picture ? file.url && <img src={file.url} alt="" /> : <Icon name="video" aria-hidden />}
      </button>
    </li>
  );
}
