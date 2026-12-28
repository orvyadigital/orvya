import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Autocomplete,
  Banner,
  Field,
  FormStack,
  Icon,
  Modal,
  ModalActions,
  Select,
  Switch,
  TextInput,
  useToast,
} from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import { useQuickAdd } from '@/app/quickAdd';
import { api, ApiError, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { suggest } from '@/lib/lookups';
import type { ConsultationsPage } from '@/modules/consultations/types';
import { useMessageContext } from '@/modules/messages/api';
import { keys, type AiMode, type ConversationDetail } from './api';
import { ContactAvatar } from './ContactAvatar';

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

/** Bloco do painel, no layout do WhatsApp Web: o título em cinza e as linhas com a margem dos cartões da lista. */
function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex min-w-0 flex-col border-t border-border py-2">
      <h3 className="m-0 px-5 py-1 text-xs font-normal text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

const ROW =
  'mx-2 flex min-h-10 min-w-0 items-center gap-3 rounded-lg px-3 py-1.5 text-left text-sm text-foreground no-underline';

/** Linha com ícone que leva a outra tela ou faz uma ação. */
function Row({
  icon,
  to,
  disabled,
  onClick,
  children,
}: {
  icon: IconName;
  to?: string;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  const inside = (
    <>
      <Icon name={icon} className="size-4.5! shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</span>
      {to && <Icon name="angle-right" className="size-4! shrink-0 text-muted-foreground" aria-hidden />}
    </>
  );
  return to ? (
    <Link to={to} className={cn(ROW, 'hover:bg-action-hover hover:no-underline')}>
      {inside}
    </Link>
  ) : (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={cn(ROW, 'cursor-pointer hover:bg-action-hover disabled:cursor-default disabled:opacity-50')}
    >
      {inside}
    </button>
  );
}

/** Ação em destaque sob o nome: o ícone em cima e o texto embaixo. */
function Tile({ icon, onClick, children }: { icon: IconName; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-w-0 flex-1 cursor-pointer flex-col items-center gap-1 rounded-lg border border-border px-2 py-2 text-xs hover:bg-action-hover"
    >
      <Icon name={icon} className="size-5!" aria-hidden />
      {children}
    </button>
  );
}

const muted = 'm-0 px-5 py-1 text-[13px] text-muted-foreground';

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
  // Processo em segredo de justiça que a pessoa não vê: só quem o acompanha troca o vínculo.
  const canEditMatter = canEdit && !(c.secrecy && c.matter && !c.matter.id);
  const contextForAdd = {
    contactId: contactId ?? undefined,
    contactLabel: c.contact?.name,
    matterId: c.matter?.id ?? undefined,
    matterLabel: c.matter?.id ? c.matter.title : undefined,
  };
  const options = people.data ?? (c.assignedTo ? [c.assignedTo] : []);
  return (
    <div className="flex flex-col pb-4">
      <div className="flex flex-col items-center gap-0.5 px-5 pt-5 pb-4 text-center">
        <ContactAvatar conversation={c} size="profile" />
        <p className="m-0 mt-2.5 text-lg leading-6 font-medium [overflow-wrap:anywhere]">{c.name}</p>
        <p className="m-0 text-[13px] text-muted-foreground">
          {[c.phone !== c.name && c.phone, c.contact?.isClient && 'Cliente'].filter(Boolean).join(' · ')}
        </p>
        {!c.contact && c.profileName && (
          <p className="m-0 text-xs text-muted-foreground">Nome no perfil do WhatsApp</p>
        )}
        {canEdit && (
          <div className="mt-3 flex w-full gap-2">
            {!contactId && (
              <Tile icon="user-plus" onClick={() => setCreating(true)}>
                Criar contato
              </Tile>
            )}
            {perms.canCreateActivity('TASK') && (
              <Tile icon="check-square" onClick={() => quickAdd('TASK', contextForAdd)}>
                Criar atividade
              </Tile>
            )}
            {contactId && (
              <Tile icon="comments" onClick={() => quickAdd('CONSULTATION', contextForAdd)}>
                Criar atendimento
              </Tile>
            )}
          </div>
        )}
      </div>

      <Block title="Contato">
        {c.contact ? (
          <>
            <Row icon="user" to={`/app/contacts/${c.contact.id}`}>
              {c.contact.name}
            </Row>
            {canEdit && (
              <Row icon="exchange" onClick={() => setLinking('contact')}>
                Trocar contato
              </Row>
            )}
          </>
        ) : (
          <>
            {c.suggestions.length > 0 && (
              <>
                <p className={muted}>
                  {c.suggestions.length > 1
                    ? 'Mais de um contato tem este telefone. Escolha:'
                    : 'Este contato tem o mesmo telefone:'}
                </p>
                {c.suggestions.map((s) => (
                  <Row
                    key={s.id}
                    icon="user"
                    disabled={!canEdit || update.isPending}
                    onClick={() => update.mutate({ contactId: s.id })}
                  >
                    {s.name}
                  </Row>
                ))}
              </>
            )}
            {canEdit ? (
              <Row icon="link" onClick={() => setLinking('contact')}>
                Já é contato
              </Row>
            ) : (
              <p className={muted}>Ainda não está nos contatos.</p>
            )}
          </>
        )}
      </Block>

      <Block title="Atendimento da conversa">
        <div className="px-5 py-1.5">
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
        </div>
        {aiMode === 'AUTO' && !c.secrecy && c.status === 'OPEN' && (
          <div className="px-5 py-2">
            <Switch
              checked={c.aiState !== 'HUMAN'}
              disabled={!canEdit || update.isPending}
              onChange={(ai) => update.mutate({ ai })}
              label="Orvya IA responde esta conversa"
            />
          </div>
        )}
      </Block>

      <Block title="Processo da conversa">
        {c.matter?.id ? (
          <Row icon="gavel" to={`/app/matters/${c.matter.id}`}>
            {c.matter.title}
          </Row>
        ) : (
          <p className={muted}>{c.matter?.title ?? 'Nenhum processo vinculado.'}</p>
        )}
        {c.secrecy && (
          <div className="px-5 py-1.5">
            <Banner tone="info">Segredo de justiça: o Orvya IA e a transcrição ficam desligados aqui.</Banner>
          </div>
        )}
        {canEditMatter && (
          <Row icon={c.matter ? 'exchange' : 'link'} onClick={() => setLinking('matter')}>
            {c.matter ? 'Trocar processo' : 'Vincular processo'}
          </Row>
        )}
        {canEditMatter && c.matter && (
          <Row icon="times" disabled={update.isPending} onClick={() => update.mutate({ matterId: null })}>
            Desvincular processo
          </Row>
        )}
      </Block>

      {contactId && (
        <Block title="Processos do cliente">
          {matters.slice(0, 5).map((m) => (
            <Row key={m.id} icon="gavel" to={`/app/matters/${m.id}`}>
              {m.title}
            </Row>
          ))}
          {!matters.length && (
            <p className={muted}>{context.isLoading ? 'Carregando…' : 'Nenhum processo.'}</p>
          )}
          {(context.data?.mattersTotal ?? matters.length) > 5 && (
            <Row icon="user" to={`/app/contacts/${contactId}`}>
              Ver todos na ficha
            </Row>
          )}
        </Block>
      )}

      {contactId && (
        <Block title="Atendimentos">
          {consultations.data?.items.map((x) => (
            <Row key={x.id} icon="comments" to={`/app/consultations/${x.id}`}>
              {x.subject}
            </Row>
          ))}
          {!consultations.data?.items.length && (
            <p className={muted}>{consultations.isLoading ? 'Carregando…' : 'Nenhum atendimento.'}</p>
          )}
        </Block>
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
