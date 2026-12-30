import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import {
  Dropdown,
  Icon,
  IconButton,
  MarkedInput,
  Tooltip,
  useToast,
  type MarkedInputHandle,
  type MenuItem,
} from '@orvya/ui';
import { Spinner } from '@orvya/ui/shadcn/spinner';
import { pastedFiles } from '@/components/ai-elements/prompt-input';
import { EmojiPicker } from './EmojiPicker';
import { styleOfKey } from './FormatBar';
import { fileSize } from './format';
import { FileIcon, fileKind } from './MediaCards';
import { hasCover, pageCount, usePdfCover } from './pdfCover';
import { breakLine, composerMarks, fromHtml, toggleStyle } from './richText';
import { useBlobUrl } from './useMedia';
import { useSlashReplies, type OpenReplies } from './useSlashReplies';

/** Um arquivo a enviar: do computador (`file`) ou do cadastro do Orvya, que não passa pelo navegador. */
export interface StageItem {
  id: string;
  name: string;
  size: number | null;
  file?: File;
}

const typeOf = (item: StageItem) => item.file?.type.split('/')[0];

/**
 * Conferir antes de enviar, no layout do WhatsApp Web: cobre a conversa abaixo do cabeçalho, com o arquivo grande, a legenda
 * dele, as miniaturas e o enviar. Cada arquivo sai numa mensagem, com a própria legenda.
 */
export function SendStage({
  conversationId,
  onManageReplies,
  items,
  captionOf,
  onCaption,
  problemOf,
  addItems,
  onFiles,
  onRemove,
  onClose,
  onSend,
}: {
  conversationId: string;
  onManageReplies: OpenReplies;
  items: StageItem[];
  captionOf: (id: string) => string;
  onCaption: (id: string, value: string) => void;
  /** O que impede o envio da legenda, ou `null`. */
  problemOf: (id: string) => string | null;
  /** Opções do + ao lado das miniaturas. */
  addItems: MenuItem[];
  onFiles: (files: File[]) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
  onSend: () => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<MarkedInputHandle>(null);
  const emojiButton = useRef<HTMLSpanElement>(null);
  const [chosen, setChosen] = useState(items[0].id);
  const [emoji, setEmoji] = useState(false);
  const [pages, setPages] = useState<number>();
  const current = items.find((i) => i.id === chosen) ?? items[0];
  const caption = captionOf(current.id);
  const problem = problemOf(current.id);
  const toast = useToast();
  const quick = useSlashReplies({
    conversationId,
    input,
    scope: current.id,
    // A legenda é só texto: o anexo da resposta não tem como ir junto com o arquivo da pessoa.
    textOnly: true,
    onInserted: (reply) => {
      if (reply.attachment) toast.info('Só o texto da resposta rápida entrou. O anexo dela não vai junto.');
    },
    onManage: onManageReplies,
  });

  // O resto da conversa fica parado enquanto a tela está por cima dele. No layout, para o foco já poder voltar à caixa.
  useLayoutEffect(() => {
    const el = root.current;
    const others = [...(el?.parentElement?.children ?? [])].filter(
      (x) => x !== el && !x.hasAttribute('inert'),
    );
    others.forEach((x) => x.setAttribute('inert', ''));
    return () => others.forEach((x) => x.removeAttribute('inert'));
  }, []);
  useEffect(() => input.current?.focus(), [current.id]);

  const send = () => {
    if (quick.pending) return;
    const wrong = items.find((i) => problemOf(i.id) || captionOf(i.id).trim() === '/');
    if (wrong) return setChosen(wrong.id);
    onSend();
  };
  const latest = useRef(send);
  latest.current = send;
  const onKeyDown = (e: KeyboardEvent): boolean => {
    const el = input.current;
    if (e.isComposing || !el) return false;
    if (quick.onKeyDown(e)) return true;
    const style = styleOfKey(e);
    const edit = style
      ? toggleStyle(el.value, el.selectionStart, el.selectionEnd, style)
      : e.key === 'Enter' && e.shiftKey
        ? breakLine(el.value, el.selectionStart, el.selectionEnd)
        : null;
    if (!style && e.key !== 'Enter') return false;
    e.preventDefault();
    if (edit) el.replaceRange(edit.from, edit.to, edit.insert, edit.select);
    else if (!style) {
      // A última letra pode ainda não ter chegado à tela: o envio lê a legenda de lá.
      if (el.value !== caption) flushSync(() => onCaption(current.id, el.value));
      latest.current();
    }
    return true;
  };

  return (
    <div
      ref={root}
      role="dialog"
      aria-label="Enviar arquivos"
      className="wa-stage"
      onKeyDown={(e) => {
        // O Escape dos menus e dos emojis abertos daqui é deles.
        if (e.key !== 'Escape' || e.defaultPrevented || !root.current?.contains(e.target as Node)) return;
        e.stopPropagation();
        onClose();
      }}
    >
      <header className="wa-stage-head">
        <IconButton label="Descartar arquivos" variant="ghost" className="no-fill" onClick={onClose}>
          <Icon name="times" />
        </IconButton>
        <p className="m-0 min-w-0 text-center">
          <span className="block truncate text-sm leading-5 font-medium">{current.name}</span>
          {pages !== undefined && (
            <span className="block text-xs leading-4 text-muted-foreground">{pageCount(pages)}</span>
          )}
        </p>
      </header>
      <div className="wa-stage-view">
        <Preview key={current.id} item={current} onPages={setPages} />
      </div>
      <div
        className="wa-stage-write"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) quick.hide();
        }}
      >
        {quick.list}
        <div className="wa-stage-caption">
          <div className="wa-editor">
            <MarkedInput
              key={current.id}
              ref={input}
              value={caption}
              marks={composerMarks}
              ariaLabel="Legenda"
              placeholder="Digite uma mensagem"
              aria={{ ...quick.aria, 'aria-invalid': problem ? 'true' : undefined }}
              onChange={(value, { start }) => {
                onCaption(current.id, value);
                quick.detect(value, start);
              }}
              onSelect={({ start, end }) => {
                if (start === end && input.current) quick.detect(input.current.value, start);
              }}
              onKeyDown={onKeyDown}
              onPaste={(data) => {
                const pasted = pastedFiles(data);
                if (!pasted.length) return fromHtml(data.getData('text/html')) ?? undefined;
                onFiles(pasted);
                return true;
              }}
            />
          </div>
          <span ref={emojiButton} className="inline-flex">
            <IconButton
              label="Emojis"
              variant="ghost"
              className="no-fill"
              aria-expanded={emoji}
              onClick={() => setEmoji((v) => !v)}
            >
              <Icon name="smile" />
            </IconButton>
          </span>
        </div>
      </div>
      {problem && (
        <p role="status" className="m-0 px-4 pt-1.5 text-center text-xs text-destructive">
          {problem}
        </p>
      )}
      <footer className="wa-stage-foot">
        <ul aria-label="Arquivos a enviar" className="wa-stage-list">
          {items.map((item) => (
            <li key={item.id} className="group/thumb relative flex shrink-0">
              <Thumb item={item} current={item.id === current.id} onClick={() => setChosen(item.id)} />
              <button
                type="button"
                aria-label={`Tirar ${item.name}`}
                className="wa-stage-remove"
                onClick={() => onRemove(item.id)}
              >
                <Icon name="times" aria-hidden />
              </button>
            </li>
          ))}
          <li className="flex shrink-0">
            <Dropdown
              align="center"
              className="wa-attach"
              trigger={(p) => (
                <IconButton {...p} label="Adicionar arquivo" variant="ghost" className="no-fill wa-stage-add">
                  <Icon name="plus" />
                </IconButton>
              )}
              items={addItems}
            />
          </li>
        </ul>
        <Tooltip content="Enviar">
          <button
            type="button"
            aria-label={items.length > 1 ? `Enviar ${items.length} arquivos` : 'Enviar'}
            className="wa-stage-send"
            onClick={send}
          >
            <Icon name="paper-plane" aria-hidden />
            {items.length > 1 && <span aria-hidden>{items.length}</span>}
          </button>
        </Tooltip>
      </footer>
      <EmojiPicker
        anchor={emojiButton}
        open={emoji}
        onClose={() => setEmoji(false)}
        onPick={(picked) => {
          const el = input.current;
          if (!el) return;
          el.replaceRange(el.selectionStart, el.selectionEnd, picked);
          requestAnimationFrame(() => el.focus());
        }}
      />
    </div>
  );
}

function Preview({ item, onPages }: { item: StageItem; onPages: (pages: number | undefined) => void }) {
  const type = typeOf(item);
  const [broken, setBroken] = useState(false);
  const url = useBlobUrl(type === 'image' || type === 'video' ? item.file! : null);
  const covered = !!item.file && hasCover(item.name, item.file.type, item.size);
  const cover = usePdfCover(covered ? item.file! : null, 600);
  useEffect(() => onPages(cover.pages), [cover.pages, onPages]);
  if (url && !broken && type === 'image')
    return <img src={url} alt={item.name} onError={() => setBroken(true)} />;
  if (url && !broken && type === 'video')
    return <video controls src={url} aria-label={item.name} onError={() => setBroken(true)} />;
  if (cover.url)
    return <img src={cover.url} alt={`Primeira página de ${item.name}`} className="wa-stage-page" />;
  if (covered && !cover.failed) return <Spinner className="m-auto size-6" />;
  const kind = fileKind(item.name);
  return (
    <div className="wa-stage-none">
      <FileIcon kind={kind} />
      <p className="m-0 text-2xl leading-7">Prévia indisponível</p>
      <p className="m-0 text-sm">
        {[item.size != null && fileSize(item.size), kind].filter(Boolean).join(' • ')}
      </p>
    </div>
  );
}

function Thumb({ item, current, onClick }: { item: StageItem; current: boolean; onClick: () => void }) {
  const type = typeOf(item);
  const url = useBlobUrl(type === 'image' ? item.file! : null);
  const cover = usePdfCover(
    item.file && hasCover(item.name, item.file.type, item.size) ? item.file : null,
    104,
  );
  const picture: ReactNode =
    url || cover.url ? (
      <img src={url ?? cover.url!} alt="" />
    ) : type === 'video' ? (
      <Icon name="video" aria-hidden />
    ) : (
      <FileIcon kind={fileKind(item.name)} />
    );
  return (
    <button
      type="button"
      aria-label={item.name}
      aria-current={current || undefined}
      className="wa-stage-thumb"
      onClick={onClick}
    >
      {picture}
    </button>
  );
}
