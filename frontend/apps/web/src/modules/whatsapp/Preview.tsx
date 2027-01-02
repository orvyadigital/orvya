import { Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import type { Conversation } from './api';
import { MessageStatus } from './MessageStatus';
import { summaryOf, TYPE_ICON } from './Quote';

/** A última mensagem ou, se for mais nova, a nota da equipe: a situação da que saiu do escritório, o ícone do tipo e o texto. */
export function Preview({ conversation: c, unread }: { conversation: Conversation; unread: boolean }) {
  const note = c.lastNote;
  if (note && (!c.lastMessageAt || note.at > c.lastMessageAt))
    return (
      <span className="wa-card-note">
        <span className="sr-only">Nota interna: </span>
        {note.by && `${note.by.split(' ')[0]}: `}
        {note.body}
      </span>
    );
  const last = c.lastMessage;
  const icon = last?.type ? TYPE_ICON[last.type] : undefined;
  return (
    <span
      className={cn(
        'flex min-w-0 flex-1 items-center gap-0.5 text-[13px] leading-4',
        unread ? 'text-foreground' : 'text-muted-foreground',
      )}
    >
      {last && last.direction === 'OUT' && last.type !== 'revoked' && last.status !== 'RECEIVED' && (
        <MessageStatus status={last.status} className="[&>.app-icon]:size-4" />
      )}
      {/* No grupo, o nome de quem escreveu vem antes: o ícone fica só nas mensagens do escritório. */}
      {icon && !(c.isGroup && last?.direction === 'IN' && last.author) && (
        <Icon name={icon} aria-hidden className="wa-last-icon mr-px size-4!" />
      )}
      <span className="min-w-0 truncate">
        {last &&
          c.isGroup &&
          last.direction === 'IN' &&
          last.author &&
          last.type !== 'revoked' &&
          `${last.author}: `}
        {last ? summaryOf(last) : (c.lastPreview ?? (c.lastMessageAt ? '' : 'Conversa nova'))}
      </span>
    </span>
  );
}
