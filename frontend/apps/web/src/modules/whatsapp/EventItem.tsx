import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Icon, IconButton, useConfirm, useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { keys, type ConversationEvent } from './api';
import { NameAvatar } from './ContactAvatar';
import { hour } from './format';
import { FormattedText } from './FormattedText';
import { eventText } from './timeline';

/** Entre as mensagens: a nota interna, em amarelo, do lado do escritório, ou o registro do que alguém fez. */
export function EventItem({ event, conversationId }: { event: ConversationEvent; conversationId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const remove = useMutation({
    mutationFn: () => api.del(`/whatsapp/notes/${event.id}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: keys.events(conversationId) });
      void qc.invalidateQueries({ queryKey: keys.lists });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (event.type !== 'NOTE')
    return (
      <p className="wa-record">
        {eventText(event)} · <time dateTime={event.at}>{hour(event.at)}</time>
      </p>
    );
  const author = event.by?.name ?? 'Equipe';
  const ask = async () => {
    const agreed = await confirm({
      title: 'Apagar esta nota?',
      message: 'Ela sai da conversa para toda a equipe.',
      warning: 'Não dá para desfazer.',
      confirmLabel: 'Apagar nota',
      danger: true,
    });
    if (agreed) remove.mutate();
  };
  return (
    <div className="wa-row" data-side="out" data-first="" data-last="">
      <div role="note" aria-label={`Nota interna de ${author}`} className="wa-bubble wa-note" data-side="out">
        <span className="wa-from">{author}</span>
        <p className="wa-text">
          <FormattedText text={event.body ?? ''} mentions={event.mentions.map((m) => `@${m.name}`)} />
        </p>
        <span className="wa-meta">
          Nota interna · <time dateTime={event.at}>{hour(event.at)}</time>
        </span>
        {event.canDelete && (
          <span className="wa-actions">
            <IconButton
              label="Apagar nota"
              variant="ghost"
              size="icon-xs"
              className="no-fill wa-mini-button wa-menu"
              disabled={remove.isPending}
              onClick={() => void ask()}
            >
              <Icon name="trash-alt" />
            </IconButton>
          </span>
        )}
      </div>
      <span aria-hidden className="wa-author">
        <NameAvatar name={author} />
      </span>
    </div>
  );
}
