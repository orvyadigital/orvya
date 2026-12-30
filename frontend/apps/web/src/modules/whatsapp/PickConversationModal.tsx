import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Modal, SearchBox, Select, Skeleton, Spinner, useToast } from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { ContactsPage } from '@/modules/contacts/types';
import { useConversations, type Conversation, type Summary } from './api';
import { ContactAvatar } from './ContactAvatar';
import { canSend, complete, entriesOf, Face, startConversation } from './NewConversationPanel';

/**
 * Escolhe a conversa que vai receber um texto pronto, como o WhatsApp Business Web faz com um link de mensagem: as
 * recentes e, na pesquisa, também os contatos que ainda não têm conversa. Nada é enviado aqui.
 */
export function PickConversationModal({
  title,
  note,
  search = '',
  summary,
  onClose,
  onPick,
}: {
  title: string;
  /** Por que a pessoa precisa escolher. */
  note?: string;
  /** Pesquisa já preenchida. */
  search?: string;
  summary: Summary;
  onClose: () => void;
  onPick: (conversation: Conversation) => void;
}) {
  const toast = useToast();
  const [q, setQ] = useState(search);
  const [chosen, setChosen] = useState('');
  const usable = summary.connections.filter(canSend);
  const connectionId = (usable.find((c) => c.id === chosen) ?? usable[0])?.id ?? '';
  const list = useConversations({ box: 'ANY', q: q || undefined });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const items = rows.filter(
    (c, n) =>
      !c.blocked && usable.some((x) => x.id === c.connectionId) && rows.findIndex((x) => x.id === c.id) === n,
  );
  const contacts = useQuery({
    queryKey: ['contacts', 'whatsapp-pick', q],
    queryFn: ({ signal }) => api.get<ContactsPage>('/contacts', { q, limit: 20 }, { signal }),
    enabled: !!q,
  });
  const people = (q ? (contacts.data?.items ?? []) : [])
    .filter((person) => !items.some((c) => c.contact?.id === person.id))
    .flatMap(entriesOf)
    .filter((entry) => complete(entry.phone));
  const start = useMutation({
    mutationFn: ({ phone, contactId }: { key: string; phone: string; contactId: string }) =>
      startConversation({ connectionId, phone, contactId }),
    onSuccess: onPick,
    onError: (e) => toast.error((e instanceof ApiError && e.fieldErrors.phone) || errorMessage(e)),
  });
  const loading = list.isLoading || (!!q && contacts.isLoading);
  const failed = list.isError ? list : contacts.isError ? contacts : null;
  return (
    <Modal open size="narrow" className="wa-dialog" unpadded onClose={onClose} title={title}>
      <div className="flex flex-col gap-3 px-4 pb-2 sm:px-6">
        {note && <p className="m-0 text-sm text-muted-foreground">{note}</p>}
        <SearchBox
          value={q}
          onCommit={setQ}
          inputLabel="Pesquisar conversa ou contato"
          placeholder="Pesquisar nome ou número"
          className="w-full"
        />
      </div>
      <div className="h-[min(26rem,50dvh)] overflow-y-auto px-2 pb-2 sm:px-4">
        {failed ? (
          <ErrorCard error={failed.error} onRetry={() => void failed.refetch()} />
        ) : loading ? (
          <Skeleton count={6} height={56} />
        ) : (
          <>
            {items.length > 0 && (
              <section aria-label="Conversas">
                <h3 className="wa-new-letter">{q ? 'Conversas' : 'Conversas recentes'}</h3>
                <ul className="m-0 flex list-none flex-col gap-px p-0">
                  {items.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        className="wa-new-row"
                        disabled={start.isPending}
                        onClick={() => onPick(c)}
                      >
                        <ContactAvatar size="list" conversation={c} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="wa-new-name">{c.name}</span>
                          <span className="wa-new-detail">
                            {[
                              c.phone !== c.name && c.phone,
                              usable.length > 1 && usable.find((x) => x.id === c.connectionId)?.name,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {list.hasNextPage && (
                  <div className="flex justify-center py-2">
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
              </section>
            )}
            {people.length > 0 && (
              <section aria-label="Contatos">
                <h3 className="wa-new-letter">Contatos</h3>
                {usable.length > 1 && (
                  <div className="px-2 pb-2">
                    <Select
                      aria-label="Enviar pelo número"
                      value={connectionId}
                      onChange={(e) => setChosen(e.target.value)}
                      options={usable.map((c) => ({
                        value: c.id,
                        label: [c.name, c.displayPhone].filter(Boolean).join(' · '),
                      }))}
                    />
                  </div>
                )}
                <ul className="m-0 flex list-none flex-col gap-px p-0">
                  {people.map(({ key, contact, phone }) => (
                    <li key={key}>
                      <button
                        type="button"
                        className="wa-new-row"
                        disabled={start.isPending}
                        onClick={() => start.mutate({ key, phone, contactId: contact.id })}
                      >
                        <Face id={contact.id} name={contact.name} />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="wa-new-name">{contact.name}</span>
                          <span className="wa-new-detail">{phone}</span>
                        </span>
                        {start.isPending && start.variables.key === key && <Spinner />}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {!items.length && !people.length && (
              <p className="m-0 px-3 py-16 text-center text-sm font-medium wrap-anywhere">
                {q
                  ? `Nenhum resultado encontrado para “${q}”`
                  : 'Nenhuma conversa ainda. Pesquise um contato.'}
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
