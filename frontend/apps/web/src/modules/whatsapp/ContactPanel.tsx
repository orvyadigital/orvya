import { useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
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
import { useStoredFlag } from '@/lib/storedFlag';
import { TagChips } from '@/modules/tags/TagChips';
import { usePerms } from '@/lib/auth';
import { date, dateTime, money } from '@/lib/format';
import { suggest } from '@/lib/lookups';
import { peekWhen, useContactPeek } from '@/components/RowPeek';
import type { ConsultationsPage } from '@/modules/consultations/types';
import { useMessageContext } from '@/modules/messages/api';
import { envelopePath, useOdsignEnabled } from '@/modules/odsign/api';
import {
  keys,
  matterOf,
  putConversation,
  uniqueById,
  useConversations,
  usePeople,
  useWhatsAppSummary,
  type AiMode,
  type ConversationDetail,
} from './api';
import { ContactAvatar } from './ContactAvatar';
import { fillDraft } from './drafts';
import { listTime, windowOpen } from './format';
import type { ConversationPatch } from './InboxCommands';
import { snoozeTime } from './snooze';
import { useIaName } from '@/modules/captain/brand';

export function useUpdateConversation(id: string) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (patch: ConversationPatch) =>
      api.patch<ConversationDetail>(`/whatsapp/conversations/${id}`, patch),
    onSuccess: (detail) => {
      putConversation(qc, detail);
      void qc.invalidateQueries({ queryKey: keys.summary });
      void qc.invalidateQueries({ queryKey: keys.events(id) });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

/** Seção do painel, que se recolhe pelo título e fica como a pessoa deixou neste navegador. */
export function Block({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useStoredFlag(`orvya.whatsapp.block.${title.replace(/^\d+ /, '')}`, true);
  return (
    <section aria-label={title} className="flex min-w-0 flex-col border-t border-border py-2">
      <h3 className="m-0">
        <button type="button" className="wa-block" aria-expanded={open} onClick={() => setOpen(!open)}>
          {title}
          <Icon name={open ? 'angle-up' : 'angle-down'} aria-hidden />
        </button>
      </h3>
      {open && children}
    </section>
  );
}

const ROW =
  'mx-2 flex min-h-10 min-w-0 items-center gap-3 rounded-control-md px-3 py-1.5 text-left text-sm text-foreground no-underline';

/** Linha com ícone que leva a outra tela ou faz uma ação. */
export function Row({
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

/** Ação em destaque sob o nome: o ícone e o texto numa pílula. */
export function Tile({
  icon,
  onClick,
  children,
}: {
  icon: IconName;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="wa-tile" onClick={onClick}>
      <Icon name={icon} aria-hidden />
      {children}
    </button>
  );
}

/** Duas linhas: o registro e, embaixo, quando ou quanto. */
const Detail = ({ late, children }: { late?: boolean; children: ReactNode }) => (
  <span className={cn('block text-xs', late ? 'text-destructive' : 'text-muted-foreground')}>{children}</span>
);

export const muted = 'm-0 px-5 py-1 text-[13px] text-muted-foreground';

/** No lugar da lista vazia: que não há nada, só a resposta do servidor diz. Sem ela, a linha busca de novo. */
const Empty = ({
  query,
  children,
}: {
  query: Pick<UseQueryResult, 'isError' | 'isPending' | 'refetch'>;
  children: ReactNode;
}) =>
  query.isError ? (
    <Row icon="sync-alt" onClick={() => void query.refetch()}>
      Não foi possível carregar.
      <Detail>Tentar de novo</Detail>
    </Row>
  ) : (
    <p className={muted}>{query.isPending ? 'Carregando…' : children}</p>
  );

/**
 * Quem está do outro lado: ficha, responsável, processo da conversa e o que o escritório tem em aberto com o cliente
 * (atividades, cobranças, assinaturas, processos e atendimentos).
 */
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
  const [linking, setLinking] = useState(false);
  const [creating, setCreating] = useState(false);
  const canEdit = !perms.readOnly && perms.can('records.create');
  const contactId = c.contact?.id ?? null;
  const context = useMessageContext(contactId);
  const consultations = useQuery({
    queryKey: ['consultations', { clientId: contactId, limit: 5 }],
    queryFn: ({ signal }) =>
      api.get<ConsultationsPage>('/consultations', { clientId: contactId, limit: 5 }, { signal }),
    enabled: !!contactId,
  });
  const toast = useToast();
  const loc = useLocation();
  const odsign = useOdsignEnabled();
  const peek = useContactPeek(contactId).data;
  const connection = useWhatsAppSummary().data?.connections.find((x) => x.id === c.connectionId);
  // A atividade e o lançamento abrem por cima da conversa.
  const overlay = (key: 'activity' | 'entry', id: string) => {
    const p = new URLSearchParams(loc.search);
    p.set(key, id);
    return `${loc.pathname}?${p}`;
  };
  /** Põe a cobrança na caixa desta conversa; quem envia é a pessoa. */
  const offerCharge = (charge: {
    description: string;
    value: string;
    dueDate: string;
    chargeUrl: string;
  }) => {
    fillDraft(
      c.id,
      `Olá! Segue o link para pagamento de ${charge.description} (${money(charge.value)}, vencimento ${date(charge.dueDate)}): ${charge.chargeUrl}`,
    );
    if (connection?.mode === 'QR' || windowOpen(c.windowEndsAt))
      toast.success('A cobrança está na caixa de mensagem. Revise e envie.');
    else
      toast.info(
        'Esta conversa só aceita um modelo agora. A cobrança aparece na caixa quando o cliente responder.',
      );
  };
  const matters = context.data?.matters ?? [];
  const contextForAdd = {
    contactId: contactId ?? undefined,
    contactLabel: c.contact?.name,
    ...matterOf(c),
  };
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
          <div className="mt-3 flex w-full flex-wrap justify-center gap-2">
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
              <Row icon="exchange" onClick={() => setLinking(true)}>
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
              <Row icon="link" onClick={() => setLinking(true)}>
                Já é contato
              </Row>
            ) : (
              <p className={muted}>Ainda não está nos contatos.</p>
            )}
          </>
        )}
      </Block>

      <ConversationCare conversation={c} aiMode={aiMode} />

      {peek?.activities && (
        <Block title="Atividades em aberto">
          {peek.activities.items.map((a) => (
            <Row key={a.id} icon="check-square" to={overlay('activity', a.id)}>
              {a.title}
              <Detail late={a.overdue}>{peekWhen(a)}</Detail>
            </Row>
          ))}
          {!peek.activities.total && <p className={muted}>Nenhuma atividade em aberto.</p>}
          {peek.activities.total > peek.activities.items.length && (
            <Row icon="user" to={`/app/contacts/${contactId}`}>
              Ver todas na ficha
            </Row>
          )}
        </Block>
      )}

      {peek?.charges && peek.charges.total > 0 && (
        <Block title="Cobranças em aberto">
          {peek.charges.items.map((charge) => {
            const text = (
              <>
                {charge.description}
                <Detail late={charge.overdue}>
                  {money(charge.value)} · {charge.overdue ? 'venceu' : 'vence'} em {date(charge.dueDate)}
                </Detail>
                {charge.chargeUrl && canEdit && <Detail>Colocar o link na mensagem</Detail>}
              </>
            );
            const { chargeUrl } = charge;
            return chargeUrl && canEdit ? (
              <Row
                key={charge.id}
                icon="hand-holding-usd"
                onClick={() => offerCharge({ ...charge, chargeUrl })}
              >
                {text}
              </Row>
            ) : (
              <Row key={charge.id} icon="hand-holding-usd" to={overlay('entry', charge.id)}>
                {text}
              </Row>
            );
          })}
        </Block>
      )}

      {contactId && odsign && (peek?.signatures?.total || canEdit) && (
        <Block title="Assinaturas">
          {peek?.signatures?.items.map((s) => (
            <Row key={s.id} icon="odsign" to={envelopePath(s.id)}>
              {s.subject}
              <Detail>{s.waitingFor ? `Aguarda ${s.waitingFor}` : s.statusLabel}</Detail>
            </Row>
          ))}
          {canEdit && (
            <Row icon="paper-plane" to={`/app/odsign/new?contato=${encodeURIComponent(contactId)}`}>
              Enviar para assinatura
            </Row>
          )}
        </Block>
      )}

      {contactId && (
        <Block title="Processos do cliente">
          {matters.slice(0, 5).map((m) => (
            <Row key={m.id} icon="gavel" to={`/app/matters/${m.id}`}>
              {m.title}
            </Row>
          ))}
          {!matters.length && <Empty query={context}>Nenhum processo.</Empty>}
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
          {!consultations.data?.items.length && <Empty query={consultations}>Nenhum atendimento.</Empty>}
        </Block>
      )}

      {contactId && <OtherConversations conversation={c} contactId={contactId} />}

      {linking && (
        <LinkModal
          kind="contact"
          loading={update.isPending}
          onClose={() => setLinking(false)}
          onLink={(contactId) => update.mutate({ contactId }, { onSuccess: () => setLinking(false) })}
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

/** Quem cuida da conversa e o processo dela: igual para o contato e para o grupo. */
export function ConversationCare({
  conversation: c,
  aiMode,
}: {
  conversation: ConversationDetail;
  aiMode: AiMode;
}) {
  const ia = useIaName();
  const perms = usePerms();
  const update = useUpdateConversation(c.id);
  const [linking, setLinking] = useState(false);
  const canEdit = !perms.readOnly && perms.can('records.create');
  // Processo em segredo de justiça que a pessoa não vê: só quem o acompanha troca o vínculo.
  const canEditMatter = canEdit && !(c.secrecy && c.matter && !c.matter.id);
  const people = usePeople(c.id).data ?? [];
  // Quem responde pela conversa continua no campo mesmo depois de sair da equipe ou de deixar de atender o número.
  const listed = !c.assignedTo || people.some((person) => person.id === c.assignedTo?.id);
  const options = c.assignedTo && !listed ? [c.assignedTo, ...people] : people;
  const number = useWhatsAppSummary().data?.connections.find((x) => x.id === c.connectionId);
  const facts = (
    [
      [
        'Situação',
        c.status === 'CLOSED'
          ? 'Fechada'
          : c.snoozedUntil
            ? `Adiada para ${snoozeTime(c.snoozedUntil)}`
            : 'Aberta',
      ],
      ['Prioridade', c.priority && 'Sim'],
      ['Etiquetas', c.lists.length > 0 && <TagChips tags={c.lists} />],
      ['Número', number?.name],
      ['Iniciada em', c.startedAt && dateTime(c.startedAt)],
    ] as [string, ReactNode][]
  ).filter(([, value]) => !!value);
  return (
    <>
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
              label={`${ia} responde esta conversa`}
            />
          </div>
        )}
      </Block>

      <Block title="Dados da conversa">
        <dl className="wa-facts">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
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
            <Banner tone="info">Segredo de justiça: o {ia} e a transcrição ficam desligados aqui.</Banner>
          </div>
        )}
        {canEditMatter && (
          <Row icon={c.matter ? 'exchange' : 'link'} onClick={() => setLinking(true)}>
            {c.matter ? 'Trocar processo' : 'Vincular processo'}
          </Row>
        )}
        {canEditMatter && c.matter && (
          <Row icon="times" disabled={update.isPending} onClick={() => update.mutate({ matterId: null })}>
            Desvincular processo
          </Row>
        )}
      </Block>
      {linking && (
        <LinkModal
          kind="matter"
          loading={update.isPending}
          onClose={() => setLinking(false)}
          onLink={(matterId) => update.mutate({ matterId }, { onSuccess: () => setLinking(false) })}
        />
      )}
    </>
  );
}

/** As conversas do mesmo contato em outros números ou telefones. */
function OtherConversations({
  conversation: c,
  contactId,
}: {
  conversation: ConversationDetail;
  contactId: string;
}) {
  const list = useConversations({ box: 'ANY', contactId });
  const others = uniqueById(list.data?.pages.flatMap((p) => p.items) ?? []).filter((x) => x.id !== c.id);
  if (!others.length) return null;
  return (
    <Block title="Outras conversas">
      {others.slice(0, 5).map((x) => (
        <Row key={x.id} icon="comments" to={`/app/crm/conversas/${x.id}`}>
          {x.phone ?? x.name}
          <Detail>
            {[x.status === 'CLOSED' && 'Fechada', x.lastMessageAt && listTime(x.lastMessageAt)]
              .filter(Boolean)
              .join(' · ')}
          </Detail>
        </Row>
      ))}
    </Block>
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
      className="wa-dialog"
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
      className="wa-dialog"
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
