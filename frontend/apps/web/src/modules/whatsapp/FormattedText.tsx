import { Fragment, type ReactNode } from 'react';
import { formatBlocks, type TextPart } from './richText';

const TAG = { bold: 'strong', italic: 'em', strike: 's', code: 'code' } as const;

function Part({ part }: { part: TextPart }) {
  let node: ReactNode = part.text;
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

/** Texto da mensagem como o WhatsApp mostra: formatação, listas, citação e links. */
export function FormattedText({ text }: { text: string }) {
  return formatBlocks(text).map(({ quote, parts }, n) => {
    const inside = parts.map((part, i) => <Part key={i} part={part} />);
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
