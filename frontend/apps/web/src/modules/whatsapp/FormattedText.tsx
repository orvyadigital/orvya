import { Fragment, useMemo, type ReactNode } from 'react';
import { splitMentions } from './mentions';
import { formatBlocks, type TextPart } from './richText';

const TAG = { bold: 'strong', italic: 'em', strike: 's', code: 'code' } as const;

function Part({ part, mentions }: { part: TextPart; mentions?: string[] }) {
  let node: ReactNode = mentions?.length ? marked(part.text, mentions) : part.text;
  if (part.href)
    node = (
      <a href={part.href} target="_blank" rel="noopener noreferrer">
        {part.text}
      </a>
    );
  for (const style of [...(part.styles ?? [])].reverse()) {
    const Tag = TAG[style];
    node = <Tag>{node}</Tag>;
  }
  return node;
}

/** As pessoas marcadas no texto do grupo, em destaque. */
const marked = (text: string, mentions: string[]): ReactNode =>
  splitMentions(text, mentions).map((piece, n) =>
    piece.mention ? (
      <span key={n} className="wa-mention">
        {piece.text}
      </span>
    ) : (
      piece.text
    ),
  );

/** Texto da mensagem como o WhatsApp mostra: formatação, listas, citação e links. */
export function FormattedText({ text, mentions }: { text: string; mentions?: string[] }) {
  const blocks = useMemo(() => formatBlocks(text), [text]);
  return blocks.map(({ quote, parts }, n) => {
    const inside = parts.map((part, i) => <Part key={i} part={part} mentions={mentions} />);
    return (
      <span key={n} className={quote ? 'wa-cited' : undefined}>
        {inside}
      </span>
    );
  });
}

/** Prévia em uma lista: a mesma formatação em texto corrido, sem links, porque a linha inteira já é o clique. */
export function FormattedLine({ text }: { text: string }) {
  return formatBlocks(text).map(({ parts }, n) => (
    <Fragment key={n}>
      {n > 0 && ' '}
      {parts.map(({ text: piece, styles }, i) => (
        <Part key={i} part={{ text: piece, styles }} />
      ))}
    </Fragment>
  ));
}
