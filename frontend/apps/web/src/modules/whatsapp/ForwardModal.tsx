import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Checkbox,
  EmptyState,
  Icon,
  IconButton,
  Modal,
  SearchBox,
  Skeleton,
  useToast,
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { ErrorCard } from '@/components/ErrorCard';
import { useConversations, type Conversation, type Message, type Summary } from './api';
import { ContactAvatar } from './ContactAvatar';
import { canForward, MEDIA_LABEL, windowOpen } from './format';
import { canSend } from './NewConversationPanel';
import { send } from './outbox';

/** Os limites do WhatsApp para o destino; o de mensagens cabe no limite de envios por minuto. */
export const MAX_TARGETS = 5;
export const MAX_FORWARD = 10;

/** Escolhe para quem encaminhar: as conversas recentes, com busca, até cinco por vez. */
export function ForwardModal({
  messages,
  summary,
  onClose,
  onSent,
}: {
  messages: Message[];
  summary: Summary;
  onClose: () => void;
  /** Com um destino só, a conversa dele abre, como no WhatsApp. */
  onSent: (only: string | null) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [chosen, setChosen] = useState<Conversation[]>([]);
  const list = useConversations({ box: 'ANY', q: q || undefined });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const items = rows.filter((c, n) => rows.findIndex((x) => x.id === c.id) === n);

  /** A Meta só entrega mensagem livre a quem escreveu nas últimas 24 horas; por QR Code, não há prazo. */
  const blocked = (c: Conversation) => {
    const connection = summary.connections.find((x) => x.id === c.connectionId);
    if (!connection || !canSend(connection)) return 'O número do escritório não está enviando';
    return connection.mode === 'QR' || windowOpen(c.windowEndsAt)
      ? null
      : 'Não escreveu nas últimas 24 horas';
  };
  const toggle = (c: Conversation) => {
    if (chosen.some((x) => x.id === c.id)) return setChosen(chosen.filter((x) => x.id !== c.id));
    if (chosen.length >= MAX_TARGETS)
      return toast.warning(`Encaminhe para até ${MAX_TARGETS} conversas por vez.`);
    setChosen([...chosen, c]);
  };

  const forward = () => {
    const sending = chosen.flatMap((c) =>
      messages.filter(canForward).map((m) =>
        send(qc, c.id, {
          kind: 'forward',
          messageId: m.id,
          body: m.type === 'contacts' ? '' : (m.body ?? ''),
          label: m.type === 'contacts' ? (m.body ?? 'Contato') : MEDIA_LABEL[m.type],
        }),
      ),
    );
    void Promise.all(sending).then((done) => {
      if (done.every(Boolean))
        toast.success(done.length > 1 ? 'Mensagens encaminhadas.' : 'Mensagem encaminhada.');
      else toast.error('Nem tudo foi encaminhado. O motivo está na conversa de destino.');
    });
    onSent(chosen.length === 1 ? chosen[0].id : null);
  };

  return (
    <Modal
      open
      size="narrow"
      className="wa-dialog"
      unpadded
      onClose={onClose}
      title={messages.length > 1 ? 'Encaminhar mensagens' : 'Encaminhar mensagem'}
      footer={
        chosen.length > 0 && (
          <div className="flex w-full items-center gap-3 pt-3">
            <p role="status" className="m-0 min-w-0 flex-1 truncate text-sm">
              {chosen.map((c) => c.name).join(', ')}
            </p>
            <IconButton
              label="Encaminhar"
              variant="default"
              className="wa-head-button wa-head-new"
              onClick={forward}
            >
              <Icon name="paper-plane" />
            </IconButton>
          </div>
        )
      }
    >
      <div className="px-4 pb-2 sm:px-6">
        <SearchBox
          value={q}
          onCommit={setQ}
          inputLabel="Procurar conversa"
          placeholder="Nome ou telefone"
          className="w-full"
        />
      </div>
      <div className="h-[min(26rem,50dvh)] overflow-y-auto px-2 pb-2 sm:px-4">
        {list.isError ? (
          <ErrorCard error={list.error} onRetry={() => list.refetch()} />
        ) : list.isLoading ? (
          <Skeleton count={6} height={56} />
        ) : !items.length ? (
          <EmptyState compact filtered={!!q} title="Nenhuma conversa encontrada" />
        ) : (
          <ul className="m-0 flex list-none flex-col p-0">
            {items.map((c) => {
              const reason = blocked(c);
              const on = chosen.some((x) => x.id === c.id);
              return (
                <li key={c.id}>
                  <label
                    className={cn(
                      'flex min-h-14 min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5',
                      reason ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:bg-action-hover',
                    )}
                  >
                    <Checkbox
                      checked={on}
                      disabled={!!reason}
                      aria-label={c.name}
                      onCheckedChange={() => toggle(c)}
                    />
                    <ContactAvatar conversation={c} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{c.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {reason ?? (c.phone !== c.name ? c.phone : null)}
                      </span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
        {list.hasNextPage && (
          <div className="flex justify-center pt-2">
            <Button
              size="sm"
              variant="ghost"
              loading={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              Carregar mais
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
