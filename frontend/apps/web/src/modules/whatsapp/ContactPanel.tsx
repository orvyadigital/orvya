import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Autocomplete,
  Banner,
  Button,
  Field,
  FormStack,
  Icon,
  IconButton,
  Modal,
  ModalActions,
  Select,
  Switch,
  TextInput,
  useToast,
} from '@orvya/ui';
import { useQuickAdd } from '@/app/quickAdd';
import { api, ApiError, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { suggest } from '@/lib/lookups';
import type { ConsultationsPage } from '@/modules/consultations/types';
import { useMessageContext } from '@/modules/messages/api';
import { keys, type AiMode, type ConversationDetail } from './api';

type Patch = {
  assignedToId?: string | null;
  status?: 'OPEN' | 'CLOSED';
  contactId?: string | null;
  matterId?: string | null;
  ai?: boolean;
};

export function useUpdateConversation(id: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (patch: Patch) => api.patch<ConversationDetail>(`/whatsapp/conversations/${id}`, patch),
    onSuccess: (detail) => {
      qc.setQueryData(keys.detail(id), detail);
      void qc.invalidateQueries({ queryKey: keys.lists });
      void qc.invalidateQueries({ queryKey: keys.summary });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

function Block({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section
      aria-label={title}
      className="flex min-w-0 flex-col gap-2 border-b border-border pb-4 last:border-b-0"
    >
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="m-0 text-sm font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

const muted = 'm-0 text-sm text-muted-foreground';

/** Quem está do outro lado: ficha, responsável, processo da conversa, processos e atendimentos do cliente. */
export function ContactPanel({
  conversation: c,
  aiMode,
}: {
  conversation: ConversationDetail;
  aiMode: AiMode;
}) {
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const update = useUpdateConversation(c.id);
  const [linking, setLinking] = useState<'contact' | 'matter' | null>(null);
  const [creating, setCreating] = useState(false);
  const canEdit = !perms.readOnly && perms.can('records.create');
  const contactId = c.contact?.id ?? null;
  const people = useQuery({
    queryKey: keys.people(c.id),
    queryFn: ({ signal }) =>
      api.get<{ id: string; name: string }[]>(`/whatsapp/conversations/${c.id}/people`, undefined, {
        signal,
      }),
    staleTime: 5 * 60_000,
  });
  const context = useMessageContext(contactId);
  const consultations = useQuery({
    queryKey: ['consultations', { clientId: contactId, limit: 5 }],
    queryFn: ({ signal }) =>
      api.get<ConsultationsPage>('/consultations', { clientId: contactId, limit: 5 }, { signal }),
    enabled: !!contactId,
  });
  const matters = context.data?.matters ?? [];
  const contextForAdd = {
    contactId: contactId ?? undefined,
    contactLabel: c.contact?.name,
    matterId: c.matter?.id ?? undefined,
    matterLabel: c.matter?.id ? c.matter.title : undefined,
  };
  const options = people.data ?? (c.assignedTo ? [c.assignedTo] : []);
  return (
    <div className="flex flex-col gap-4 p-4">
      <Block title="Contato">
        {c.contact ? (
          <>
            <Link to={`/app/contacts/${c.contact.id}`} className="text-sm font-medium">
              {c.contact.name}
            </Link>
            <p className={muted}>
              {[c.phone, c.contact.isClient ? 'Cliente' : null].filter(Boolean).join(' · ')}
            </p>
            {canEdit && (
              <Button
                size="sm"
                variant="outline"
                className="self-start"
                onClick={() => setLinking('contact')}
              >
                Trocar contato
              </Button>
            )}
          </>
        ) : (
          <>
            <p className="m-0 text-sm font-medium">Contato novo</p>
            <p className={muted}>
              {[c.profileName && `No WhatsApp: ${c.profileName}`, c.phone].filter(Boolean).join(' · ')}
            </p>
            {c.suggestions.length > 0 && (
              <div className="flex flex-col gap-1">
                <p className={muted}>
                  {c.suggestions.length > 1
                    ? 'Mais de um contato tem este telefone. Escolha:'
                    : 'Este contato tem o mesmo telefone:'}
                </p>
                {c.suggestions.map((s) => (
                  <Button
                    key={s.id}
                    size="sm"
                    variant="outline"
                    className="self-start"
                    disabled={!canEdit || update.isPending}
                    onClick={() => update.mutate({ contactId: s.id })}
                  >
                    {s.name}
                  </Button>
                ))}
              </div>
            )}
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" icon={<Icon name="user-plus" />} onClick={() => setCreating(true)}>
                  Criar contato
                </Button>
                <Button size="sm" variant="outline" onClick={() => setLinking('contact')}>
                  Já é contato
                </Button>
              </div>
            )}
          </>
        )}
      </Block>

      <Block title="Atendimento da conversa">
        <Field label="Responsável" htmlFor="wa-assigned">
          <Select
            id="wa-assigned"
            value={c.assignedTo?.id ?? ''}
            disabled={!canEdit || update.isPending}
            placeholder="Sem responsável"
            onChange={(e) => update.mutate({ assignedToId: e.target.value || null })}
            options={options.map((p) => ({ value: p.id, label: p.name }))}
          />
        </Field>
        {aiMode === 'AUTO' && !c.secrecy && c.status === 'OPEN' && (
          <Switch
            checked={c.aiState !== 'HUMAN'}
            disabled={!canEdit || update.isPending}
            onChange={(ai) => update.mutate({ ai })}
            label="Orvya IA responde esta conversa"
          />
        )}
      </Block>

      <Block
        title="Processo da conversa"
        action={
          canEdit &&
          c.matter && (
            <IconButton
              label="Desvincular processo"
              variant="ghost"
              size="icon-xs"
              onClick={() => update.mutate({ matterId: null })}
            >
              <Icon name="times" />
            </IconButton>
          )
        }
      >
        {c.matter?.id ? (
          <Link to={`/app/matters/${c.matter.id}`} className="text-sm">
            {c.matter.title}
          </Link>
        ) : (
          <p className={muted}>{c.matter?.title ?? 'Nenhum processo vinculado.'}</p>
        )}
        {c.secrecy && (
          <Banner tone="info">Segredo de justiça: o Orvya IA e a transcrição ficam desligados aqui.</Banner>
        )}
        {canEdit && (
          <Button size="sm" variant="outline" className="self-start" onClick={() => setLinking('matter')}>
            {c.matter ? 'Trocar processo' : 'Vincular processo'}
          </Button>
        )}
      </Block>

      {contactId && (
        <Block title="Processos do cliente">
          {matters.length ? (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {matters.slice(0, 5).map((m) => (
                <li key={m.id} className="min-w-0">
                  <Link to={`/app/matters/${m.id}`} className="block truncate text-sm">
                    {m.title}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className={muted}>{context.isLoading ? 'Carregando…' : 'Nenhum processo.'}</p>
          )}
          {(context.data?.mattersTotal ?? matters.length) > 5 && (
            <Link to={`/app/contacts/${contactId}`} className="text-sm">
              Ver todos na ficha
            </Link>
          )}
        </Block>
      )}

      {contactId && (
        <Block title="Atendimentos">
          {consultations.data?.items.length ? (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {consultations.data.items.map((x) => (
                <li key={x.id} className="min-w-0">
                  <Link to={`/app/consultations/${x.id}`} className="block truncate text-sm">
                    {x.subject}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className={muted}>{consultations.isLoading ? 'Carregando…' : 'Nenhum atendimento.'}</p>
          )}
        </Block>
      )}

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          {perms.canCreateActivity('TASK') && (
            <Button
              size="sm"
              variant="outline"
              icon={<Icon name="plus" />}
              onClick={() => quickAdd('TASK', contextForAdd)}
            >
              Criar atividade
            </Button>
          )}
          {contactId && (
            <Button
              size="sm"
              variant="outline"
              icon={<Icon name="plus" />}
              onClick={() => quickAdd('CONSULTATION', contextForAdd)}
            >
              Criar atendimento
            </Button>
          )}
        </div>
      )}

      {linking && (
        <LinkModal
          kind={linking}
          loading={update.isPending}
          onClose={() => setLinking(null)}
          onLink={(target) =>
            update.mutate(linking === 'contact' ? { contactId: target } : { matterId: target }, {
              onSuccess: () => setLinking(null),
            })
          }
        />
      )}
      {creating && (
        <CreateContactModal
          conversation={c}
          onClose={() => setCreating(false)}
          onCreated={(created) => {
            setCreating(false);
            update.mutate({ contactId: created });
          }}
        />
      )}
    </div>
  );
}

function LinkModal({
  kind,
  loading,
  onClose,
  onLink,
}: {
  kind: 'contact' | 'matter';
  loading: boolean;
  onClose: () => void;
  onLink: (id: string) => void;
}) {
  const [chosen, setChosen] = useState<{ id: string; label: string } | null>(null);
  const label = kind === 'contact' ? 'Contato' : 'Processo';
  return (
    <Modal
      open
      size="narrow"
      onClose={onClose}
      title={kind === 'contact' ? 'Vincular contato' : 'Vincular processo'}
      footer={
        <ModalActions
          onCancel={onClose}
          confirmLabel="Vincular"
          loading={loading}
          disabled={!chosen}
          onConfirm={() => chosen && onLink(chosen.id)}
        />
      }
    >
      <Field label={label} required htmlFor="wa-link">
        <Autocomplete
          id="wa-link"
          value={chosen}
          onChange={setChosen}
          load={suggest(kind)}
          placeholder="Digite para procurar"
        />
      </Field>
    </Modal>
  );
}

/** Criação em um passo: nome e telefone já vêm da conversa; o resto se completa depois, na ficha. */
function CreateContactModal({
  conversation: c,
  onClose,
  onCreated,
}: {
  conversation: ConversationDetail;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(c.profileName ?? '');
  const [isClient, setIsClient] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>('/contacts', {
        kind: 'PERSON',
        name: name.trim(),
        isClient,
        phones: c.phone ? [{ type: 'WHATSAPP', number: c.phone }] : [],
      }),
    onSuccess: ({ id }) => {
      void qc.invalidateQueries({ queryKey: ['contacts'] });
      toast.success('Contato criado.');
      onCreated(id);
    },
    onError: (e) => {
      setError(e instanceof ApiError ? (e.fieldErrors.name ?? null) : null);
      toast.error(errorMessage(e));
    },
  });
  return (
    <Modal
      open
      size="narrow"
      onClose={onClose}
      title="Criar contato"
      footer={
        <ModalActions
          onCancel={onClose}
          cancelDisabled={create.isPending}
          confirmLabel="Criar"
          loading={create.isPending}
          onConfirm={() => (name.trim() ? create.mutate() : setError('Obrigatório'))}
        />
      }
    >
      <FormStack>
        <Field label="Nome" required htmlFor="wa-name" error={error}>
          <TextInput
            id="wa-name"
            value={name}
            maxLength={200}
            invalid={!!error}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {c.phone && (
          <Field label="WhatsApp" htmlFor="wa-phone">
            <TextInput id="wa-phone" value={c.phone} readOnly />
          </Field>
        )}
        <Switch checked={isClient} onChange={setIsClient} label="Já é cliente do escritório" />
      </FormStack>
    </Modal>
  );
}
