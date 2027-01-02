import { Icon, IconButton, type IconName } from '@orvya/ui';
import type { Message, Quoted } from './api';
import { MEDIA_LABEL } from './format';
import { toneStyle } from './tones';
import { mediaPath, useMedia, useSeen } from './useMedia';

/** Ícone de cada tipo de mensagem que não é texto. */
export const TYPE_ICON: Record<string, IconName> = {
  image: 'image',
  sticker: 'smile',
  video: 'video',
  audio: 'microphone',
  voice: 'microphone',
  document: 'file-alt',
  location: 'map-marker-alt',
  contacts: 'user',
  revoked: 'ban',
};

/** O que a mensagem diz em uma linha: o texto ou a legenda, o nome do arquivo ou o do tipo. */
export const summaryOf = (q: Quoted) =>
  // Uma API anterior só manda a prévia, já com o nome do tipo.
  (q.type && (q.text || q.mediaName || (q.type === 'contacts' ? 'Contato' : MEDIA_LABEL[q.type]))) ||
  q.preview;

/** A mensagem que está sendo respondida, no mesmo formato em que a API devolve a citada. */
export function quoteOf(m: Message): Quoted {
  const type = m.revoked ? 'revoked' : m.type;
  const text = m.body ?? m.transcript;
  return {
    id: m.id,
    direction: m.direction === 'OUT' ? 'OUT' : 'IN',
    author: m.author,
    authorId: m.authorId,
    preview: text ?? MEDIA_LABEL[m.type] ?? 'Mensagem',
    type,
    text,
    mediaName: m.media?.name ?? null,
    mediaReady: m.media?.status === 'READY',
  };
}

/**
 * Mensagem citada, no balão, no layout do WhatsApp Web: a faixa ao lado, quem escreveu e o texto; na mídia, o
 * ícone do tipo com a legenda ou o nome do arquivo e, na foto, a miniatura no canto.
 */
export function Quote({ quoted: q, contactName }: { quoted: Quoted; contactName: string }) {
  const icon = q.type ? TYPE_ICON[q.type] : undefined;
  const picture = (q.type === 'image' || q.type === 'sticker') && q.mediaReady;
  return (
    <>
      <span className="wa-quote-body">
        <span
          className="wa-quote-author"
          data-side={q.direction === 'OUT' ? 'out' : 'in'}
          style={toneStyle(q.direction === 'OUT' ? null : q.authorId)}
        >
          {q.direction === 'OUT' ? 'Escritório' : (q.author ?? contactName)}
        </span>
        <span className="wa-quote-text">
          {icon && <Icon name={icon} aria-hidden />}
          {summaryOf(q)}
        </span>
      </span>
      {picture && <Thumb id={q.id} />}
    </>
  );
}

function Thumb({ id }: { id: string }) {
  const { ref, seen } = useSeen<HTMLSpanElement>();
  const file = useMedia(mediaPath(id), seen);
  return (
    <span ref={ref} aria-hidden className="wa-quote-thumb">
      {file.url && <img src={file.url} alt="" />}
    </span>
  );
}

/** A mensagem que está sendo respondida, acima da caixa, no mesmo cartão dos anexos (AttachedFiles; 02/01/2027, pedido do dono). */
export function Replying({
  quoted: q,
  contactName,
  onCancel,
}: {
  quoted: Quoted;
  contactName: string;
  onCancel: () => void;
}) {
  const picture = (q.type === 'image' || q.type === 'sticker') && !!q.mediaReady;
  const file = useMedia(mediaPath(q.id), picture);
  return (
    <div role="group" aria-label="Respondendo" className="wa-files">
      <div>
        <span aria-hidden className="wa-files-icon">
          {file.url ? (
            <img src={file.url} alt="" draggable={false} />
          ) : (
            <Icon name={(q.type && TYPE_ICON[q.type]) || 'undo'} />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-[18px] font-semibold">
            {q.direction === 'OUT' ? 'Escritório' : (q.author ?? contactName)}
          </span>
          <span className="block truncate text-[13px] leading-[18px] text-muted-foreground">
            {summaryOf(q)}
          </span>
        </span>
        <IconButton
          label="Cancelar resposta"
          variant="ghost"
          size="icon-xs"
          className="no-fill wa-mini-button"
          onClick={onCancel}
        >
          <Icon name="times" />
        </IconButton>
      </div>
    </div>
  );
}
