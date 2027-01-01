import type { MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Checkbox, Icon } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { TagChips } from '@/modules/tags/TagChips';
import type { Conversation } from './api';
import { ContactAvatar } from './ContactAvatar';
import { listTime } from './format';
import { Preview } from './Preview';
import { snoozeTime } from './snooze';

const situation = (c: Conversation) =>
  c.status === 'CLOSED' ? 'Fechada' : c.snoozedUntil ? `Adiada para ${snoozeTime(c.snoozedUntil)}` : 'Aberta';

/** A caixa em tabela: uma linha por conversa, que abre ao lado, por cima. */
export function ConversationTable({
  items,
  current,
  linkTo,
  numberName,
  picked,
  onToggle,
  onToggleAll,
  onContextMenu,
}: {
  items: Conversation[];
  current: string | undefined;
  linkTo: (id: string) => string;
  /** Só com mais de um número. */
  numberName?: (id: string) => string | undefined;
  /** Ausente para quem só lê. */
  picked?: string[];
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onContextMenu: (event: MouseEvent<HTMLElement>, conversation: Conversation) => void;
}) {
  const navigate = useNavigate();
  const chosen = items.filter((c) => picked?.includes(c.id)).length;
  return (
    <table className="wa-table">
      <thead>
        <tr>
          {picked && (
            <th scope="col" className="w-10">
              <Checkbox
                checked={chosen > 0 && chosen === items.length}
                indeterminate={chosen > 0 && chosen < items.length}
                onCheckedChange={onToggleAll}
                aria-label="Escolher todas as conversas da tela"
              />
            </th>
          )}
          <th scope="col">Contato</th>
          <th scope="col">Última mensagem</th>
          <th scope="col">Responsável</th>
          <th scope="col">Situação</th>
          <th scope="col">Etiquetas</th>
          {numberName && <th scope="col">Número</th>}
          <th scope="col">Iniciada</th>
          <th scope="col">Atividade</th>
        </tr>
      </thead>
      <tbody>
        {items.map((c) => {
          const unread = c.unread > 0 || c.markedUnread;
          return (
            <tr
              key={c.id}
              data-current={c.id === current || undefined}
              onContextMenu={(event) => onContextMenu(event, c)}
              // A linha inteira abre a conversa; o nome é o link de quem usa o teclado ou abre em outra aba.
              onClick={(event) => {
                if (!(event.target as Element).closest('a, button, [data-slot="checkbox-field"]'))
                  navigate(linkTo(c.id));
              }}
            >
              {picked && (
                <td>
                  <Checkbox
                    checked={picked.includes(c.id)}
                    onCheckedChange={() => onToggle(c.id)}
                    aria-label={`Escolher a conversa com ${c.name}`}
                  />
                </td>
              )}
              <td>
                <span className="flex min-w-0 items-center gap-2">
                  <ContactAvatar conversation={c} size="small" />
                  <Link
                    to={linkTo(c.id)}
                    aria-current={c.id === current ? 'page' : undefined}
                    className={cn(
                      'max-w-48 min-w-0 truncate text-foreground no-underline',
                      unread ? 'font-semibold' : 'font-medium',
                    )}
                  >
                    {c.name}
                  </Link>
                  {c.priority && (
                    <span className="flex shrink-0 text-muted-foreground">
                      <Icon name="flag" className="size-3.5!" aria-hidden />
                      <span className="sr-only">Prioridade</span>
                    </span>
                  )}
                </span>
              </td>
              <td className="w-2/5 max-w-0">
                <span className="flex min-w-0">
                  <Preview conversation={c} unread={unread} />
                </span>
              </td>
              <td>{c.assignedTo?.name ?? <span className="text-muted-foreground">Sem responsável</span>}</td>
              <td>{situation(c)}</td>
              <td>
                <TagChips tags={c.lists} max={2} />
              </td>
              {numberName && <td>{numberName(c.connectionId)}</td>}
              <td>{c.startedAt && <time dateTime={c.startedAt}>{listTime(c.startedAt)}</time>}</td>
              <td>
                {c.lastMessageAt && <time dateTime={c.lastMessageAt}>{listTime(c.lastMessageAt)}</time>}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
