import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Icon, MentionInput, useToast, type MentionInputHandle } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { keys, usePeople, type ConversationEvent } from './api';
import { fillDraft, getDraft, setDraft, watchDraft } from './drafts';
import { EmojiPicker } from './EmojiPicker';
import { Inserters } from './Inserters';
import { mentionsIn } from './mentions';

const MAX_NOTE = 5000;
const draftKey = (id: string) => `${id}:nota`;

/** Nota interna: só a equipe vê, e o @ avisa a pessoa. Vale também com a janela de 24 horas fechada. */
export function NoteBox({ conversationId: id, active }: { conversationId: string; active: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const people = usePeople(id, active);
  const [text, setText] = useState(() => getDraft(draftKey(id)));
  const mentions = useRef<string[]>([]);
  const input = useRef<MentionInputHandle>(null);
  const emojiAnchor = useRef<HTMLSpanElement>(null);
  const [emoji, setEmoji] = useState(false);
  useEffect(() => setDraft(draftKey(id), text), [id, text]);
  useEffect(() => watchDraft(draftKey(id), setText), [id]);
  const staff = people.data ?? [];
  const options = staff.map((p) => ({ id: p.id, label: p.name }));
  /** Os marcados agora e, como o rascunho de antes de trocar de conversa volta só como texto, quem ele cita pelo nome inteiro. */
  const notified = () => {
    const marked = mentions.current;
    const named = new Set(mentionsIn(text, staff).map((p) => p.name));
    staff.filter((p) => marked.includes(p.id)).forEach((p) => named.delete(p.name));
    return [...marked, ...staff.filter((p) => named.has(p.name)).map((p) => p.id)];
  };
  const save = useMutation({
    mutationFn: () =>
      api.post<ConversationEvent>(`/whatsapp/conversations/${id}/notes`, {
        body: text.trim(),
        mentionIds: notified(),
      }),
    // A resposta pode chegar com a pessoa em outra conversa: o rascunho sai já no envio e só volta se a nota não for salva.
    onMutate: () => setDraft(draftKey(id), ''),
    onSuccess: (note) => {
      qc.setQueryData<ConversationEvent[]>(keys.events(id), (list) =>
        list?.some((e) => e.id === note.id) ? list : [...(list ?? []), note],
      );
      void qc.invalidateQueries({ queryKey: keys.lists });
      mentions.current = [];
      setText('');
    },
    onError: (e) => {
      fillDraft(draftKey(id), text);
      toast.error(errorMessage(e));
    },
  });
  return (
    <div className="wa-notebox">
      <MentionInput
        ref={input}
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
        submitLabel="Adicionar nota"
        textSubmit
        submitting={save.isPending}
        onSubmit={() => save.mutate()}
        tools={
          <Inserters
            box="note"
            pinned={['emoji']}
            more={[
              {
                key: 'emoji',
                label: 'Emojis',
                icon: <Icon name="smile" />,
                anchor: emojiAnchor,
                expanded: emoji,
                run: () => setEmoji((v) => !v),
              },
              {
                key: 'mention',
                label: 'Avisar alguém',
                icon: <Icon name="user-plus" />,
                run: () => input.current?.insert('@'),
              },
            ]}
          />
        }
      />
      <EmojiPicker
        anchor={emojiAnchor}
        open={emoji}
        onClose={() => setEmoji(false)}
        onPick={(picked) => input.current?.insert(picked)}
      />
    </div>
  );
}
