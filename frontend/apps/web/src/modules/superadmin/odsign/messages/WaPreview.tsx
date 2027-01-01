import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { odsData } from '../client';
import type { WaPreviewData } from './types';

const MARKS: [RegExp, (content: ReactNode) => ReactNode][] = [
  [/\*([^*\n]+)\*/, (c) => <strong>{c}</strong>],
  [/(?<=^|\s)_([^_\n]+)_(?=\s|$|[.,!?])/, (c) => <em>{c}</em>],
  [/~([^~\n]+)~/, (c) => <s>{c}</s>],
];
/** *negrito*, _itálico_ e ~riscado~, como no WhatsApp. */
function format(text: string): ReactNode {
  const first = MARKS.map(([pattern, wrap]) => ({ match: pattern.exec(text), wrap }))
    .filter((f) => f.match)
    .sort((a, b) => a.match!.index - b.match!.index)[0];
  if (!first?.match) return text;
  const { match, wrap } = first;
  return (
    <>
      {text.slice(0, match.index)}
      {wrap(format(match[1]))}
      {format(text.slice(match.index + match[0].length))}
    </>
  );
}

/** A imagem do modelo, lida pela API: o endereço que vem nas props é o do ODSign. */
function useTemplateImage(address: string | null | undefined) {
  const path = address ? address.replace(/^.*?\/superadmin(?=\/)/, '') : '';
  const q = useQuery({
    queryKey: ['ods-image', path],
    queryFn: ({ signal }) =>
      api.file(odsData(path), undefined, 'imagem', signal).then((file) => {
        if (!file.blob.type.startsWith('image/')) throw new Error('Não é uma imagem.');
        return file.blob;
      }),
    enabled: !!path,
    retry: false,
    staleTime: Infinity,
  });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!q.data) return setUrl(null);
    const next = URL.createObjectURL(q.data);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [q.data]);
  return { url, failed: q.isError };
}

/** A mensagem como aparece no WhatsApp: balão, rodapé e botões. */
export function WaPreview({ preview, sender }: { preview: WaPreviewData; sender?: string }) {
  const image = useTemplateImage(preview.image);
  return (
    <div className="rounded-lg bg-muted p-4" role="group" aria-label="Prévia da mensagem no WhatsApp">
      {sender && <p className="m-0 mb-3 text-center text-xs text-muted-foreground">{sender}</p>}
      <div className="max-w-[340px]">
        <div className="rounded-lg rounded-tl-none bg-card px-3 py-2 text-foreground shadow-sm">
          {preview.image &&
            (image.url ? (
              <img
                src={image.url}
                alt="Imagem do modelo"
                className="mb-2 max-h-80 w-full rounded bg-muted object-contain"
              />
            ) : (
              <p className="m-0 mb-2 rounded bg-muted px-3 py-6 text-center text-xs text-muted-foreground">
                {image.failed ? 'A imagem do modelo não abriu agora.' : 'Carregando a imagem…'}
              </p>
            ))}
          {preview.header && (
            <p className="m-0 mb-1 text-sm font-semibold [overflow-wrap:anywhere]">{preview.header}</p>
          )}
          {preview.body ? (
            <p className="m-0 text-sm [overflow-wrap:anywhere]">
              {preview.body.split('\n').map((line, i) => (
                <Fragment key={i}>
                  {i > 0 && <br />}
                  {format(line)}
                </Fragment>
              ))}
            </p>
          ) : (
            <p className="m-0 text-sm italic text-muted-foreground">Escreva o texto da mensagem…</p>
          )}
          {preview.footer && <p className="m-0 mt-1 text-xs text-muted-foreground">{preview.footer}</p>}
        </div>
        {preview.buttons.map((b, i) => (
          <div
            key={i}
            className="mt-0.5 rounded-lg bg-card px-3 py-2 text-center text-sm font-medium text-primary-text shadow-sm"
          >
            {b.text}
          </div>
        ))}
      </div>
    </div>
  );
}
