import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Field, FormStack, Icon, IconButton, Select, TextInput, useToast } from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { useRequestIntent } from '@/lib/useRequestIntent';
import { putConversation, type ConnectionLite, type ConversationDetail } from './api';
import { ChosenPeople, usePeopleChoice } from './PeopleChoice';
import { People, useNumberChoice } from './NewConversationPanel';

/** Novo grupo, no lugar da lista como no WhatsApp Web: primeiro as pessoas, depois o nome. */
export function NewGroupPanel({
  connections,
  preferred,
  onBack,
  onOpen,
}: {
  /** Números por QR Code com os grupos ligados. */
  connections: ConnectionLite[];
  preferred?: string;
  onBack: () => void;
  onOpen: (id: string) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const people = usePeopleChoice();
  const [naming, setNaming] = useState(false);
  const [subject, setSubject] = useState('');
  const [error, setError] = useState('');
  const { connectionId, select } = useNumberChoice(connections, preferred);
  const intent = useRequestIntent();
  const create = useMutation({
    mutationFn: () => {
      const body = { connectionId, subject: subject.trim(), phones: people.list.map((p) => p.phone) };
      return api.post<ConversationDetail>('/whatsapp/groups', body, undefined, {
        headers: intent.headers(body),
      });
    },
    onSuccess: (c) => {
      putConversation(qc, c);
      const missing = people.list.length - ((c.group?.size ?? people.list.length + 1) - 1);
      if (missing > 0)
        toast.warning('O grupo foi criado, mas nem todos entraram. Convide pelo link, nos dados do grupo.');
      onOpen(c.id);
    },
    onError: (e) => {
      const problem = e instanceof ApiError ? e.fieldErrors.subject : undefined;
      if (problem) setError(problem);
      else toast.error((e instanceof ApiError && e.fieldErrors.phones) || errorMessage(e));
    },
  });
  const back = () => (naming ? setNaming(false) : onBack());
  return (
    <section
      aria-label="Novo grupo"
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        if (event.currentTarget.contains(event.target as Node)) back();
      }}
    >
      <div className="wa-bar">
        <IconButton
          label="Voltar"
          variant="ghost"
          className="no-fill wa-tool"
          disabled={create.isPending}
          onClick={back}
        >
          <Icon name="arrow-left" />
        </IconButton>
        <h2 className="wa-title">{naming ? 'Novo grupo' : 'Adicionar pessoas'}</h2>
      </div>
      {naming ? (
        <form
          className="px-4 pt-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!subject.trim()) setError('Dê um nome ao grupo.');
            else if (!create.isPending) create.mutate();
          }}
        >
          <FormStack>
            <Field label="Nome do grupo" required htmlFor="wa-group-name" error={error}>
              <TextInput
                id="wa-group-name"
                value={subject}
                maxLength={100}
                autoFocus
                invalid={!!error}
                onChange={(e) => {
                  setError('');
                  setSubject(e.target.value);
                }}
              />
            </Field>
            {connections.length > 1 && (
              <Field label="Número do escritório" htmlFor="wa-group-number">
                <Select id="wa-group-number" {...select} />
              </Field>
            )}
            <p className="m-0 text-[13px] text-muted-foreground">
              {people.list.map((p) => p.contact?.name ?? p.phone).join(', ')}
            </p>
            <Button type="submit" loading={create.isPending}>
              Criar grupo
            </Button>
          </FormStack>
        </form>
      ) : (
        <>
          <ChosenPeople people={people} />
          <People q={q} onSearch={setQ} chosen={people.keys} onPick={people.toggle} />
          {people.list.length > 0 && (
            <div className="border-t border-border p-3">
              <Button className="w-full" onClick={() => setNaming(true)}>
                Avançar
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
