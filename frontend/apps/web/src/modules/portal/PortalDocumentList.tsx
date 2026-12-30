import { Icon } from '@orvya/ui';
import { date } from '@/lib/format';

/** Listas do portal: itens com filete à esquerda. */
export const timeline = 'm-0 flex list-none flex-col gap-4 p-0';
/** `overflow-wrap:anywhere`: nomes de documento, locais e textos sem espaço quebram no celular em vez de estourar o card. */
export const timelineItem =
  'min-w-0 border-l-3 border-border dark:border-accent pl-3 [overflow-wrap:anywhere]';
export const muted = 'text-sm text-muted-foreground';

export interface PortalDocument {
  id: string;
  kind: string;
  description: string;
  createdAt: string;
}

/** Documentos compartilhados com o cliente, cada um com o link para baixar ou abrir. */
export function PortalDocumentList({ documents }: { documents: PortalDocument[] }) {
  return (
    <ul className={timeline}>
      {documents.map((doc) => (
        <li key={doc.id} className={timelineItem}>
          <a
            href={`/api/v1/portal/documents/${doc.id}/download`}
            target="_blank"
            rel="noopener noreferrer"
            className="row"
          >
            <Icon name={doc.kind === 'LINK' ? 'external-link' : 'download'} size="xs" aria-hidden />
            {doc.description}
          </a>
          <div className={muted}>{date(doc.createdAt)}</div>
        </li>
      ))}
    </ul>
  );
}
