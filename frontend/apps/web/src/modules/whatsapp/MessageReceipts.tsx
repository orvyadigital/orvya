import { useQuery } from '@tanstack/react-query';
import { Modal, Skeleton } from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { keys, type Message } from './api';
import type { Receipt, Receipts } from './groups';
import { MessageStatus } from './MessageStatus';
import { Face } from './NewConversationPanel';

/** "Dados da mensagem" de um grupo: quem leu, a quem foi entregue e quantos faltam. */
export function MessageReceipts({ message, onClose }: { message: Message; onClose: () => void }) {
  const query = useQuery({
    queryKey: [...keys.all, 'receipts', message.id],
    queryFn: ({ signal }) =>
      api.get<Receipts>(`/whatsapp/messages/${message.id}/receipts`, undefined, { signal }),
    refetchInterval: 15_000,
  });
  const { data } = query;
  return (
    <Modal
      open
      placement="drawer"
      size="narrow"
      unpadded
      className="wa-dialog"
      onClose={onClose}
      title="Dados da mensagem"
    >
      {query.isError && !data ? (
        <div className="p-4">
          <ErrorCard error={query.error} onRetry={() => query.refetch()} />
        </div>
      ) : !data ? (
        <div className="p-4">
          <Skeleton count={5} height={48} />
        </div>
      ) : (
        <div className="wa-chat pb-4">
          <List title="Lida por" status="READ" people={data.read} />
          <List title="Entregue a" status="DELIVERED" people={data.delivered} />
          {data.pending > 0 && (
            <p className="m-0 px-5 py-3 text-[13px] text-muted-foreground">
              {data.pending === 1 ? 'Falta 1 pessoa receber.' : `Faltam ${data.pending} pessoas receberem.`}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

function List({ title, status, people }: { title: string; status: 'READ' | 'DELIVERED'; people: Receipt[] }) {
  return (
    <section aria-label={title} className="border-b border-border px-3 py-2">
      <h3 className="m-0 flex items-center gap-1.5 px-2 py-1 text-xs font-normal text-muted-foreground">
        <MessageStatus status={status} />
        {title}
      </h3>
      {people.length ? (
        <ul className="m-0 list-none p-0">
          {people.map((p) => (
            <li key={p.id} className="flex min-h-14 items-center gap-2.5 px-2 py-1.5">
              <Face id={p.id} name={p.name} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="wa-new-name">{p.name}</span>
                <span className="wa-new-detail">{dateTime(p.at)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 px-2 py-1.5 text-sm text-muted-foreground">Ninguém ainda.</p>
      )}
    </section>
  );
}
