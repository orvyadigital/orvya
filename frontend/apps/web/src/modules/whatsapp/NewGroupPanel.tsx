import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Field, FormStack, Icon, IconButton, Select, TextInput, useToast } from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { keys, type ConnectionLite, type ConversationDetail } from './api';
import { ChosenPeople, usePeopleChoice } from './PeopleChoice';
import { People } from './NewConversationPanel';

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
  const [chosen, setChosen] = useState(preferred);
  const connectionId = (connections.find((c) => c.id === chosen) ?? connections[0])?.id ?? '';
  const create = useMutation({
    mutationFn: () =>
      api.post<ConversationDetail>('/whatsapp/groups', {
        connectionId,
        subject: subject.trim(),
        phones: people.list.map((p) => p.phone),
      }),
    onSuccess: (c) => {
      qc.setQueryData(keys.detail(c.id), c);
      void qc.invalidateQueries({ queryKey: keys.lists });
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
      <div className="flex min-h-14 shrink-0 items-center gap-1 pr-3 pl-1.5">
        <IconButton
          label="Voltar"
          variant="ghost"
          className="no-fill wa-head-button"
          disabled={create.isPending}
          onClick={back}
        >
          <Icon name="arrow-left" />
        </IconButton>
        <h2 className="m-0 min-w-0 flex-1 truncate font-heading text-[18px]">
          {naming ? 'Novo grupo' : 'Adicionar pessoas ao grupo'}
        </h2>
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
                <Select
                  id="wa-group-number"
                  value={connectionId}
                  onChange={(e) => setChosen(e.target.value)}
                  options={connections.map((c) => ({
                    value: c.id,
                    label: [c.name, c.displayPhone].filter(Boolean).join(' · '),
                  }))}
                />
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
          <People
            q={q}
            onSearch={setQ}
            number={null}
            pending={undefined}
            chosen={people.keys}
            onPick={people.toggle}
          />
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
