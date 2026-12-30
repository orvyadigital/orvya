import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Icon, IconButton, SearchBox, Select, Skeleton, Spinner, useToast } from '@orvya/ui';
import { ErrorCard } from '@/components/ErrorCard';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { ContactListItem, ContactsPage } from '@/modules/contacts/types';
import { putConversation, startConversation, uniqueById, type ConnectionLite } from './api';
import { ContactAvatar } from './ContactAvatar';
import { fold } from './format';
import { NewGroupPanel } from './NewGroupPanel';

/** Número que está enviando: conectado, dentro do limite do plano e pronto. */
export const canSend = (c: ConnectionLite) => c.status === 'ACTIVE' && !c.suspended && !c.needsPin;

/** Por qual número do escritório a conversa sai: o escolhido ou, sem ele na lista, o primeiro. */
export function useNumberChoice(connections: ConnectionLite[], preferred = '') {
  const [chosen, setChosen] = useState(preferred);
  const connectionId = (connections.find((c) => c.id === chosen) ?? connections[0])?.id ?? '';
  return {
    connectionId,
    /** O que o campo de escolha recebe. */
    select: {
      value: connectionId,
      onChange: (e: ChangeEvent<HTMLSelectElement>) => setChosen(e.target.value),
      options: connections.map((c) => ({
        value: c.id,
        label: [c.name, c.displayPhone].filter(Boolean).join(' · '),
      })),
    },
  };
}

export const digits = (phone: string) => phone.replace(/\D/g, '');
/** Telefone com DDD; o resto da conferência é da API. */
export const complete = (phone: string) => digits(phone).length >= 10;
/** A pesquisa é um telefone, e não um nome nem um CPF pontuado. */
const isPhone = (term: string) => /^[\d\s()+-]+$/.test(term) && complete(term);

type Person = Pick<ContactListItem, 'id' | 'name'>;
interface Entry {
  key: string;
  contact: Person;
  phone: string;
}

/** Um contato com dois telefones aparece duas vezes, como no WhatsApp, com o do WhatsApp primeiro. */
export function entriesOf(contact: ContactListItem): Entry[] {
  const seen = new Set<string>();
  const phones = [...(contact.phones ?? [])]
    .sort((a, b) => Number(b.type === 'WHATSAPP') - Number(a.type === 'WHATSAPP'))
    .map((p) => p.number ?? '')
    .filter((number) => complete(number) && !seen.has(digits(number)) && !!seen.add(digits(number)));
  const shown = phones.length ? phones : [contact.phones?.[0]?.number ?? ''];
  return shown.map((phone, index) => ({ key: `${contact.id}:${index}`, contact, phone }));
}

/** A letra da seção; o que não começa com letra fica em "#". */
const letterOf = (name: string) => {
  const first = fold(name.trim()).charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : '#';
};

export interface Target {
  phone: string;
  contact: Person | null;
}

/**
 * O escritório escreve primeiro. Abre no lugar da lista, como no WhatsApp Business Web (29/12/2026, pedido do dono): a
 * pesquisa, os contatos por letra e, no botão do alto, o teclado para digitar um telefone.
 */
export function NewConversationPanel({
  connections,
  preferred,
  onBack,
  onOpen,
}: {
  connections: ConnectionLite[];
  /** O número filtrado na lista, que já vem escolhido. */
  preferred?: string;
  onBack: () => void;
  onOpen: (id: string) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [dialing, setDialing] = useState<Target | null>(null);
  const [phoneError, setPhoneError] = useState('');
  const [grouping, setGrouping] = useState(false);
  const usable = connections.filter(canSend);
  const { connectionId, select } = useNumberChoice(usable, preferred);
  const start = useMutation({
    mutationFn: ({ phone, contact }: Target) =>
      startConversation({ connectionId, phone: phone.trim(), contactId: contact?.id }),
    onSuccess: (c) => {
      putConversation(qc, c);
      onOpen(c.id);
    },
    onError: (e) => {
      const problem = e instanceof ApiError ? e.fieldErrors.phone : undefined;
      if (problem && dialing) setPhoneError(problem);
      else toast.error(problem ?? errorMessage(e));
    },
  });
  const open = (target: Target) => {
    if (!start.isPending && connectionId) start.mutate(target);
  };
  const dial = (target: Target | null) => {
    setPhoneError('');
    setDialing(target);
  };
  const back = () => (dialing ? dial(null) : onBack());
  const number = usable.length > 1 && (
    <div className="px-3 pt-2">
      <Select aria-label="Enviar pelo número" {...select} />
    </div>
  );
  if (grouping)
    return (
      <NewGroupPanel
        connections={usable.filter((c) => c.groups)}
        preferred={connectionId}
        onBack={() => setGrouping(false)}
        onOpen={onOpen}
      />
    );
  return (
    <section
      aria-label="Nova conversa"
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        // As opções do número abrem fora do painel: o Esc delas é só delas.
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        if (event.currentTarget.contains(event.target as Node)) back();
      }}
    >
      <div className="flex min-h-14 shrink-0 items-center gap-1 pr-3 pl-1.5">
        <IconButton label="Voltar" variant="ghost" className="no-fill wa-head-button" onClick={back}>
          <Icon name="arrow-left" />
        </IconButton>
        <h2 className="m-0 min-w-0 flex-1 truncate font-heading text-[18px]">
          {dialing ? 'Telefone' : 'Nova conversa'}
        </h2>
        {!dialing && (
          <IconButton
            label="Digitar um telefone"
            variant="ghost"
            className="no-fill wa-head-button"
            onClick={() => dial({ phone: '', contact: null })}
          >
            <Drawing name="dialpad" />
          </IconButton>
        )}
      </div>
      {dialing ? (
        <Dialpad
          target={dialing}
          number={number}
          error={phoneError}
          pending={start.isPending}
          onChange={(phone) => dial({ ...dialing, phone })}
          onStart={() =>
            complete(dialing.phone) ? open(dialing) : setPhoneError('Informe o telefone com DDD.')
          }
        />
      ) : (
        <People
          q={q}
          onSearch={setQ}
          number={number}
          pending={start.isPending ? start.variables : undefined}
          onPick={(target) => (complete(target.phone) ? open(target) : dial(target))}
          onGroup={usable.some((c) => c.groups) ? () => setGrouping(true) : undefined}
        />
      )}
    </section>
  );
}

/** Pesquisa e contatos por letra. Com `chosen`, cada linha marca e desmarca a pessoa. */
export function People({
  q,
  onSearch,
  number,
  pending,
  onPick,
  onGroup,
  chosen,
}: {
  q: string;
  onSearch: (q: string) => void;
  number?: ReactNode;
  pending?: Target;
  onPick: (target: Target) => void;
  onGroup?: () => void;
  /** Telefones já escolhidos, só com os dígitos. */
  chosen?: Set<string>;
}) {
  const navigate = useNavigate();
  const list = useInfiniteQuery({
    queryKey: ['contacts', 'whatsapp', q],
    queryFn: ({ pageParam, signal }) =>
      api.get<ContactsPage>('/contacts', { q: q || undefined, limit: 50, cursor: pageParam }, { signal }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const more = () => {
    if (list.hasNextPage && !list.isFetching) void list.fetchNextPage();
  };
  // Um contato cadastrado entre uma página e outra empurra os demais: o repetido sai.
  const entries = uniqueById(list.data?.pages.flatMap((p) => p.items) ?? []).flatMap(entriesOf);
  const sections: { letter: string; entries: Entry[] }[] = [];
  for (const entry of entries) {
    const letter = letterOf(entry.contact.name);
    const last = sections.at(-1);
    if (last?.letter === letter) last.entries.push(entry);
    else sections.push({ letter, entries: [entry] });
  }
  const typed = isPhone(q) ? q : '';
  return (
    <>
      <div className="px-3">
        <SearchBox
          value={q}
          onCommit={onSearch}
          autoFocus
          inputLabel="Pesquisar contato ou telefone"
          placeholder="Pesquisar nome ou número"
          className="h-9 w-full [&_[data-field-frame]]:h-9 [&_input]:text-[13px]"
        />
      </div>
      {number}
      <div
        className="min-h-0 flex-1 overflow-y-auto px-2 pt-2 pb-2"
        onScroll={(event) => {
          const box = event.currentTarget;
          if (box.scrollHeight - box.scrollTop - box.clientHeight < 600) more();
        }}
      >
        {!q && onGroup && (
          <button type="button" className="wa-new-row" onClick={onGroup}>
            <span className="wa-new-badge">
              <Icon name="users" aria-hidden />
            </span>
            <span className="wa-new-name">Novo grupo</span>
          </button>
        )}
        {!q && !chosen && (
          <button
            type="button"
            className="wa-new-row"
            onClick={() => navigate(`/app/contacts/new?returnTo=${encodeURIComponent('/app/crm/conversas')}`)}
          >
            <span className="wa-new-badge">
              <Icon name="user-plus" aria-hidden />
            </span>
            <span className="wa-new-name">Novo contato</span>
          </button>
        )}
        {typed && (
          <PhoneRow
            phone={typed}
            pending={pending?.phone === typed && !pending.contact}
            detail={chosen && 'Adicionar este telefone'}
            on={chosen?.has(digits(typed))}
            onClick={() => onPick({ phone: typed, contact: null })}
          />
        )}
        {list.isError ? (
          <ErrorCard error={list.error} onRetry={() => list.refetch()} />
        ) : list.isLoading ? (
          <div className="px-2 pt-2">
            <Skeleton count={8} height={56} />
          </div>
        ) : !entries.length ? (
          !typed && (
            <p className="m-0 px-3 py-16 text-center text-sm font-medium wrap-anywhere">
              {q ? `Nenhum resultado encontrado para “${q}”` : 'Nenhum contato cadastrado'}
            </p>
          )
        ) : (
          sections.map((section) => (
            <section key={section.entries[0]!.key} aria-label={section.letter}>
              <h3 className="wa-new-letter">{section.letter}</h3>
              <ul className="m-0 flex list-none flex-col gap-px p-0">
                {section.entries.map(({ key, contact, phone }) => (
                  <li key={key}>
                    <button
                      type="button"
                      className="wa-new-row"
                      disabled={!!chosen && !complete(phone)}
                      aria-pressed={chosen ? chosen.has(digits(phone)) : undefined}
                      onClick={() => onPick({ phone, contact: { id: contact.id, name: contact.name } })}
                    >
                      <Face id={contact.id} name={contact.name} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="wa-new-name">{contact.name}</span>
                        <span className="wa-new-detail">{phone || 'Sem telefone cadastrado'}</span>
                      </span>
                      {pending?.contact?.id === contact.id && pending.phone === phone && <Spinner />}
                      {chosen?.has(digits(phone)) && (
                        <Icon name="check" className="text-primary" aria-hidden />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
        {list.hasNextPage && (
          <div className="flex justify-center py-2">
            <Button size="sm" variant="ghost" loading={list.isFetchingNextPage} onClick={more}>
              Carregar mais
            </Button>
          </div>
        )}
      </div>
    </>
  );
}

const KEYS = [
  ['1', ''],
  ['2', 'ABC'],
  ['3', 'DEF'],
  ['4', 'GHI'],
  ['5', 'JKL'],
  ['6', 'MNO'],
  ['7', 'PQRS'],
  ['8', 'TUV'],
  ['9', 'WXYZ'],
  ['+', ''],
  ['0', ''],
] as const;
const MAX = 40;

function Dialpad({
  target,
  number,
  error,
  pending,
  onChange,
  onStart,
}: {
  target: Target;
  number: ReactNode;
  error: string;
  pending: boolean;
  onChange: (phone: string) => void;
  onStart: () => void;
}) {
  const { phone, contact } = target;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onStart();
  };
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-2.5">
      <form className="px-3" onSubmit={submit}>
        <input
          type="tel"
          autoFocus
          value={phone}
          maxLength={MAX}
          aria-label="Telefone"
          aria-invalid={!!error || undefined}
          aria-describedby="wa-new-hint"
          placeholder="Telefone"
          autoComplete="off"
          className="wa-new-phone"
          onChange={(e) => onChange(e.target.value)}
        />
      </form>
      {number}
      <div className="flex min-h-[72px] flex-col justify-center px-2">
        {complete(phone) && !error ? (
          <PhoneRow phone={phone.trim()} name={contact?.name} pending={pending} onClick={onStart} />
        ) : (
          <p
            id="wa-new-hint"
            role={error ? 'alert' : undefined}
            className={
              error
                ? 'm-0 px-2 text-center text-[13px] text-destructive'
                : 'm-0 px-2 text-center text-[13px] text-muted-foreground'
            }
          >
            {error ||
              (contact
                ? `Insira o telefone de ${contact.name} para iniciar uma conversa`
                : 'Insira um número de telefone para iniciar uma conversa')}
          </p>
        )}
      </div>
      {/* O mousedown não tira o foco do campo, nem abre o teclado do celular. */}
      <div className="grid grid-cols-3 px-2" onMouseDown={(event) => event.preventDefault()}>
        {KEYS.map(([key, letters]) => (
          <button
            key={key}
            type="button"
            aria-label={key}
            className="wa-new-key"
            onClick={() => phone.length < MAX && onChange(phone + key)}
          >
            <span>{key}</span>
            {key !== '+' && key !== '0' && <span className="wa-new-letters">{letters}</span>}
          </button>
        ))}
        <button
          type="button"
          aria-label="Apagar"
          className="wa-new-key"
          onClick={() => onChange(phone.slice(0, -1))}
        >
          <Drawing name="backspace" />
        </button>
      </div>
    </div>
  );
}

function PhoneRow({
  phone,
  name,
  pending,
  detail = 'Iniciar conversa',
  on,
  onClick,
}: {
  phone: string;
  name?: string;
  pending: boolean;
  detail?: string;
  /** Escolhido, onde se escolhe mais de um. */
  on?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="wa-new-row" aria-pressed={on} onClick={onClick}>
      <Face id={phone} name={name ?? null} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="wa-new-name">{name ?? phone}</span>
        <span className="wa-new-detail">{name ? phone : detail}</span>
      </span>
      {pending && <Spinner />}
      {on && <Icon name="check" className="text-primary" aria-hidden />}
    </button>
  );
}

export const Face = ({ id, name }: { id: string; name: string | null }) => (
  <ContactAvatar
    size="list"
    conversation={{ id, contact: null, profileName: name, isGroup: false, photoAt: null }}
  />
);

/** Os dois desenhos que o catálogo do app não tem, do Material (Apache 2.0), como os de icons.ts. */
const DRAWINGS = {
  dialpad:
    'M12 19c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zM6 1c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm12-8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm-6 8c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0-6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm-6 0c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0-6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z',
  backspace:
    'M22 3H7c-.69 0-1.23.35-1.59.88L0 12l5.41 8.11c.36.53.9.89 1.59.89h15c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H7.07L2.4 12l4.66-7H22v14zm-11.59-2L14 13.41 17.59 17 19 15.59 15.41 12 19 8.41 17.59 7 14 10.59 10.41 7 9 8.41 12.59 12 9 15.59z',
};
const Drawing = ({ name }: { name: keyof typeof DRAWINGS }) => (
  <span className="app-icon" aria-hidden>
    <svg viewBox="0 0 24 24" fill="currentColor" focusable="false">
      <path d={DRAWINGS[name]} />
    </svg>
  </span>
);
