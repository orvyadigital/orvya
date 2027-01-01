import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MentionInput, useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { keys, usePeople, type ConversationEvent } from './api';
import { getDraft, setDraft } from './drafts';

const MAX_NOTE = 5000;
const draftKey = (id: string) => `${id}:nota`;

/** Nota interna: só a equipe vê, e o @ avisa a pessoa. Vale também com a janela de 24 horas fechada. */
export function NoteBox({ conversationId: id, active }: { conversationId: string; active: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const people = usePeople(id, active);
  const [text, setText] = useState(() => getDraft(draftKey(id)));
  const mentions = useRef<string[]>([]);
  useEffect(() => setDraft(draftKey(id), text), [id, text]);
  const options = (people.data ?? []).map((p) => ({ id: p.id, label: p.name }));
  const save = useMutation({
    mutationFn: () =>
      api.post<ConversationEvent>(`/whatsapp/conversations/${id}/notes`, {
        body: text.trim(),
        // O rascunho de antes de trocar de conversa volta só como texto: a menção é achada pelo nome.
        mentionIds: mentions.current.length
          ? mentions.current
          : options.filter((o) => text.includes(`@${o.label}`)).map((o) => o.id),
      }),
    onSuccess: (note) => {
      qc.setQueryData<ConversationEvent[]>(keys.events(id), (list) =>
        list?.some((e) => e.id === note.id) ? list : [...(list ?? []), note],
      );
      void qc.invalidateQueries({ queryKey: keys.lists });
      mentions.current = [];
      setText('');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="wa-notebox">
      <MentionInput
        value={text}
        onChange={(value, ids) => {
          setText(value);
          mentions.current = ids;
        }}
        options={options}
        loading={people.isLoading}
        failed={people.isError}
        maxLength={MAX_NOTE}
        ariaLabel="Nota interna"
        placeholder="Escreva para a equipe. Use @ para avisar alguém"
        submitLabel="Salvar nota"
        textSubmit
        submitting={save.isPending}
        onSubmit={() => save.mutate()}
      />
    </div>
  );
}
