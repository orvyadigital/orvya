import { useRef, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Badge,
  Button,
  Dropdown,
  Field,
  Icon,
  IconButton,
  Modal,
  ModalActions,
  SearchBox,
  Skeleton,
  Switch,
  Textarea,
  TextInput,
  useConfirm,
  useToast,
  type MenuItem,
} from '@orvya/ui';
import { useNavigate } from 'react-router-dom';
import { useQuickAdd } from '@/app/quickAdd';
import { ErrorCard } from '@/components/ErrorCard';
import { api, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { date } from '@/lib/format';
import { keys, type ConversationDetail } from './api';
import { ContactAvatar } from './ContactAvatar';
import { Block, ConversationCare, muted, Row, Tile } from './ContactPanel';
import { fold } from './format';
import { FormattedText } from './FormattedText';
import {
  groupPath,
  notAddedText,
  useGroup,
  useGroupChange,
  useStartPrivate,
  type Group,
  type GroupSettings,
  type JoinRequest,
  type NotAdded,
  type Participant,
} from './groups';
import { Face, People } from './NewConversationPanel';
import { ChosenPeople, usePeopleChoice } from './PeopleChoice';

/** Quantos membros aparecem antes do "Ver todos". */
const FIRST = 10;

/** Dados do grupo, na ordem do WhatsApp Web: foto e nome, descrição, permissões, convite, membros e sair. */
export function GroupPanel({
  conversation: c,
  onOpen,
}: {
  conversation: ConversationDetail;
  /** Abre outra conversa. */
  onOpen: (id: string) => void;
}) {
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const query = useGroup(c.id);
  const change = useGroupChange(c.id);
  const [editing, setEditing] = useState<'subject' | 'description' | null>(null);
  const [adding, setAdding] = useState(false);
  const g = query.data;
  const canEdit = !perms.readOnly && perms.can('records.create');
  if (!g)
    return query.isError ? (
      <div className="p-4">
        <ErrorCard error={query.error} onRetry={() => query.refetch()} />
      </div>
    ) : (
      <div className="p-4">
        <Skeleton count={6} height={48} />
      </div>
    );
  const patch = (body: Partial<GroupSettings> | { subject?: string; description?: string }, done?: string) =>
    change.mutateAsync({ run: () => api.patch<Group>(groupPath(c.id), body), done });
  return (
    <div className="flex flex-col pb-4">
      <div className="flex flex-col items-center gap-0.5 px-5 pt-5 pb-4 text-center">
        <Photo conversation={c} canEdit={canEdit && g.can.edit} />
        <p className="m-0 mt-2.5 flex items-center gap-1 text-lg leading-6 font-medium [overflow-wrap:anywhere]">
          {g.subject}
          {canEdit && g.can.edit && (
            <Pencil label="Mudar o nome do grupo" onClick={() => setEditing('subject')} />
          )}
        </p>
        <p className="m-0 text-[13px] text-muted-foreground">
          Grupo · {g.size === 1 ? '1 membro' : `${g.size} membros`}
        </p>
        {canEdit && (
          <div className="mt-3 flex w-full justify-center gap-2">
            {g.can.add && (
              <Tile icon="user-plus" onClick={() => setAdding(true)}>
                Adicionar
              </Tile>
            )}
            {perms.canCreateActivity('TASK') && (
              <Tile
                icon="check-square"
                onClick={() =>
                  quickAdd('TASK', {
                    matterId: c.matter?.id ?? undefined,
                    matterLabel: c.matter?.id ? c.matter.title : undefined,
                  })
                }
              >
                Criar atividade
              </Tile>
            )}
          </div>
        )}
      </div>

      <Block title="Descrição do grupo">
        <div className="flex items-start gap-1 px-5 py-1 text-sm">
          <p className="m-0 min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {g.description ? (
              <FormattedText text={g.description} />
            ) : (
              <span className="text-muted-foreground">Sem descrição.</span>
            )}
          </p>
          {canEdit && g.can.edit && (
            <Pencil label="Mudar a descrição do grupo" onClick={() => setEditing('description')} />
          )}
        </div>
        {g.createdAt && (
          <p className={muted}>
            Grupo criado{g.createdBy && ` por ${g.createdBy}`} em {date(g.createdAt)}
          </p>
        )}
      </Block>

      <Block title="Notificações">
        <Mute conversation={c} />
      </Block>

      {canEdit && g.can.manage && (
        <Permissions
          settings={g.settings}
          busy={change.isPending}
          onChange={(s) => void patch(s).catch(() => {})}
        />
      )}
      {canEdit && g.can.manage && <Invite id={c.id} />}
      {canEdit && g.can.manage && <Requests id={c.id} />}

      <Members conversation={c} group={g} canEdit={canEdit} onAdd={() => setAdding(true)} onOpen={onOpen} />

      <ConversationCare conversation={c} aiMode="OFF" />

      {!g.left && !perms.readOnly && perms.can('records.editOthers') && (
        <div className="flex flex-col border-t border-border py-2">
          <Leave name={g.subject ?? 'grupo'} id={c.id} />
        </div>
      )}

      {editing && (
        <TextModal
          kind={editing}
          value={(editing === 'subject' ? g.subject : g.description) ?? ''}
          loading={change.isPending}
          onClose={() => setEditing(null)}
          onSave={(value) =>
            void patch({ [editing]: value })
              .then(() => setEditing(null))
              .catch(() => {})
          }
        />
      )}
      {adding && <AddModal id={c.id} onClose={() => setAdding(false)} />}
    </div>
  );
}

const Pencil = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <IconButton
    label={label}
    variant="ghost"
    size="icon-xs"
    className="no-fill wa-mini-button shrink-0"
    onClick={onClick}
  >
    <Icon name="edit" />
  </IconButton>
);

function Photo({ conversation: c, canEdit }: { conversation: ConversationDetail; canEdit: boolean }) {
  const change = useGroupChange(c.id);
  const file = useRef<HTMLInputElement>(null);
  if (!canEdit) return <ContactAvatar conversation={c} size="profile" />;
  const upload = (photo: File) => {
    const form = new FormData();
    form.append('file', photo, photo.name);
    change.mutate({
      run: () => api.upload<Group>(`${groupPath(c.id)}/photo`, form),
      done: 'Foto do grupo atualizada.',
    });
  };
  return (
    <>
      <Dropdown
        align="center"
        trigger={(p) => (
          <button
            {...p}
            type="button"
            aria-label="Foto do grupo"
            aria-busy={change.isPending || undefined}
            disabled={change.isPending}
            className="no-fill cursor-pointer rounded-full border-0 bg-transparent p-0 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            <ContactAvatar conversation={c} size="profile" />
          </button>
        )}
        items={[
          {
            label: c.photoAt ? 'Trocar a foto' : 'Colocar uma foto',
            icon: <Icon name="image" />,
            onClick: () => file.current?.click(),
          },
          {
            label: 'Tirar a foto',
            icon: <Icon name="trash-alt" />,
            hidden: !c.photoAt,
            onClick: () =>
              change.mutate({
                run: () => api.del<Group>(`${groupPath(c.id)}/photo`),
                done: 'O grupo está sem foto.',
              }),
          },
        ]}
      />
      <input
        ref={file}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const [photo] = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = '';
          if (photo) upload(photo);
        }}
      />
    </>
  );
}

/** Só para a própria pessoa, como no menu da conversa. */
function Mute({ conversation: c }: { conversation: ConversationDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const mute = useMutation({
    mutationFn: (on: boolean) =>
      api.patch<ConversationDetail>(`/whatsapp/conversations/${c.id}/state`, { mute: on ? 'ALWAYS' : null }),
    onSuccess: (detail) => {
      qc.setQueryData(keys.detail(c.id), detail);
      void qc.invalidateQueries({ queryKey: keys.lists });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="px-5 py-2">
      <Switch
        checked={c.muted}
        disabled={mute.isPending}
        onChange={(on) => mute.mutate(on)}
        label="Silenciar notificações"
      />
    </div>
  );
}

function Permissions({
  settings,
  busy,
  onChange,
}: {
  settings: GroupSettings;
  busy: boolean;
  onChange: (patch: Partial<GroupSettings>) => void;
}) {
  const line = (checked: boolean, label: string, patch: (on: boolean) => Partial<GroupSettings>) => (
    <div className="px-5 py-2">
      <Switch checked={checked} disabled={busy} label={label} onChange={(on) => onChange(patch(on))} />
    </div>
  );
  return (
    <>
      <Block title="Os membros podem">
        {line(!settings.infoAdminsOnly, 'Editar os dados do grupo', (on) => ({ infoAdminsOnly: !on }))}
        {line(!settings.messagesAdminsOnly, 'Enviar mensagens', (on) => ({ messagesAdminsOnly: !on }))}
        {line(settings.membersCanAdd, 'Adicionar outras pessoas', (on) => ({ membersCanAdd: on }))}
        {line(settings.membersCanShareHistory, 'Enviar o histórico a quem entra', (on) => ({
          membersCanShareHistory: on,
        }))}
      </Block>
      <Block title="Os administradores podem">
        {line(settings.approvalRequired, 'Aprovar novos membros', (on) => ({ approvalRequired: on }))}
      </Block>
    </>
  );
}

/** Link de convite: só é pedido ao WhatsApp quando alguém quer usá-lo. */
function Invite({ id }: { id: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const path = `${groupPath(id)}/link`;
  const copy = useMutation({
    mutationFn: async (renew: boolean) => {
      const { link } = await (renew ? api.post<{ link: string }>(path) : api.get<{ link: string }>(path));
      return navigator.clipboard.writeText(link).then(
        () => null,
        () => link,
      );
    },
    onSuccess: (link, renewed) =>
      link
        ? toast.info(`Copie o link: ${link}`)
        : toast.success(
            renewed ? 'Link novo copiado. O anterior não funciona mais.' : 'Link de convite copiado.',
          ),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const renew = async () => {
    const ok = await confirm({
      title: 'Redefinir o link de convite?',
      message: 'O link atual para de funcionar, e quem o recebeu não entra mais por ele.',
      confirmLabel: 'Redefinir',
      danger: true,
    });
    if (ok) copy.mutate(true);
  };
  return (
    <Block title="Convite">
      <Row icon="link" disabled={copy.isPending} onClick={() => copy.mutate(false)}>
        Copiar o link de convite
      </Row>
      <Row icon="exchange" disabled={copy.isPending} onClick={() => void renew()}>
        Redefinir o link
      </Row>
    </Block>
  );
}

function Requests({ id }: { id: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const path = `${groupPath(id)}/requests`;
  const queryKey = [...keys.group(id), 'requests'];
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.get<{ items: JoinRequest[] }>(path, undefined, { signal }),
    staleTime: 60_000,
    retry: false,
  });
  const answer = useMutation({
    mutationFn: (body: { id: string; approve: boolean }) => api.post<{ items: JoinRequest[] }>(path, body),
    onSuccess: (data) => {
      qc.setQueryData(queryKey, data);
      void qc.invalidateQueries({ queryKey: keys.group(id), exact: true });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const items = query.data?.items ?? [];
  if (!items.length) return null;
  return (
    <Block title={items.length === 1 ? '1 pedido para entrar' : `${items.length} pedidos para entrar`}>
      <ul className="m-0 list-none px-3 py-0">
        {items.map((r) => (
          <li key={r.id} className="flex min-h-14 items-center gap-2.5 px-2 py-1.5">
            <Face id={r.id} name={r.name} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="wa-new-name">{r.name}</span>
              {r.phone && <span className="wa-new-detail">{r.phone}</span>}
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={answer.isPending}
              onClick={() => answer.mutate({ id: r.id, approve: false })}
            >
              Recusar
            </Button>
            <Button
              size="sm"
              disabled={answer.isPending}
              onClick={() => answer.mutate({ id: r.id, approve: true })}
            >
              Aprovar
            </Button>
          </li>
        ))}
      </ul>
    </Block>
  );
}

function Members({
  conversation: c,
  group: g,
  canEdit,
  onAdd,
  onOpen,
}: {
  conversation: ConversationDetail;
  group: Group;
  canEdit: boolean;
  onAdd: () => void;
  onOpen: (id: string) => void;
}) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const change = useGroupChange(c.id);
  const talk = useStartPrivate(c.connectionId, onOpen);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const term = fold(q.trim());
  const number = term.replace(/\D/g, '');
  const found = term
    ? g.participants.filter(
        (p) => fold(p.name).includes(term) || (number.length > 2 && !!p.number?.includes(number)),
      )
    : g.participants;
  const shown = term || all ? found : found.slice(0, FIRST);
  const act = (p: Participant, action: 'remove' | 'promote' | 'demote', done: string) =>
    change.mutate({ run: () => api.post<Group>(`${groupPath(c.id)}/person`, { id: p.id, action }), done });
  const remove = async (p: Participant) => {
    const ok = await confirm({
      title: `Remover ${p.name}?`,
      message: `A pessoa sai do grupo ${g.subject ?? ''} e deixa de receber as mensagens dele.`,
      confirmLabel: 'Remover',
      danger: true,
    });
    if (ok) act(p, 'remove', `${p.name} saiu do grupo.`);
  };
  const menu = (p: Participant): MenuItem[] => [
    {
      label: 'Conversar',
      icon: <Icon name="comments" />,
      hidden: !canEdit || !p.number,
      onClick: () => talk.mutate(p.number!),
    },
    {
      label: 'Abrir a ficha do contato',
      icon: <Icon name="user" />,
      hidden: !p.contactId,
      onClick: () => navigate(`/app/contacts/${p.contactId}`),
    },
    {
      label: 'Tornar administrador do grupo',
      icon: <Icon name="star" />,
      hidden: !canEdit || !g.can.manage || p.role !== 'MEMBER',
      onClick: () => act(p, 'promote', `${p.name} agora é administrador do grupo.`),
    },
    {
      label: 'Remover como administrador',
      icon: <Icon name="minus" />,
      hidden: !canEdit || !g.can.manage || p.role !== 'ADMIN',
      onClick: () => act(p, 'demote', `${p.name} não é mais administrador do grupo.`),
    },
    {
      label: 'Remover do grupo',
      icon: <Icon name="trash-alt" />,
      hidden: !canEdit || !g.can.manage || p.role === 'OWNER',
      onClick: () => void remove(p),
    },
  ];
  return (
    <Block title={g.size === 1 ? '1 membro' : `${g.size} membros`}>
      {g.participants.length > FIRST && (
        <div className="px-5 py-1.5">
          <SearchBox
            value={q}
            onCommit={setQ}
            inputLabel="Pesquisar membro"
            placeholder="Pesquisar membro"
            className="h-9 w-full [&_[data-field-frame]]:h-9 [&_input]:text-[13px]"
          />
        </div>
      )}
      {canEdit && g.can.add && !term && (
        <div className="px-3">
          <button type="button" className="wa-new-row" onClick={onAdd}>
            <span className="wa-new-badge">
              <Icon name="user-plus" aria-hidden />
            </span>
            <span className="wa-new-name">Adicionar membro</span>
          </button>
        </div>
      )}
      <ul className="m-0 list-none px-3 py-0" aria-busy={change.isPending || undefined}>
        {shown.map((p) => {
          const items = p.me ? [] : menu(p).filter((i) => !i.hidden);
          return (
            <li key={p.id} className="flex min-h-14 items-center gap-2.5 rounded-lg px-2 py-1.5">
              <Face id={p.id} name={p.me ? null : p.name} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="wa-new-name">{p.name}</span>
                {p.phone && <span className="wa-new-detail">{p.phone}</span>}
              </span>
              {p.role !== 'MEMBER' && <Badge tone="neutral">Administrador</Badge>}
              {items.length > 0 && (
                <Dropdown
                  align="end"
                  trigger={(t) => (
                    <IconButton
                      {...t}
                      label={`Opções de ${p.name}`}
                      variant="ghost"
                      size="icon-xs"
                      className="no-fill wa-mini-button"
                      disabled={change.isPending || talk.isPending}
                    >
                      <Icon name="angle-down" />
                    </IconButton>
                  )}
                  items={items}
                />
              )}
            </li>
          );
        })}
      </ul>
      {term && !found.length && <p className={muted}>Nenhum membro encontrado.</p>}
      {!term && !all && g.participants.length > FIRST && (
        <Row icon="users" onClick={() => setAll(true)}>
          Ver todos ({g.participants.length - FIRST} a mais)
        </Row>
      )}
    </Block>
  );
}

function Leave({ id, name }: { id: string; name: string }): ReactNode {
  const confirm = useConfirm();
  const change = useGroupChange(id);
  const leave = async () => {
    const ok = await confirm({
      title: `Sair de “${name}”?`,
      message:
        'O número do escritório sai do grupo no WhatsApp, para todas as pessoas do escritório. As mensagens já recebidas continuam aqui.',
      warning: 'Para voltar, alguém do grupo precisa adicionar o número ou enviar o convite.',
      confirmLabel: 'Sair do grupo',
      danger: true,
    });
    if (ok)
      change.mutate({
        run: () => api.post<Group>(`${groupPath(id)}/leave`),
        done: 'O número saiu do grupo.',
      });
  };
  return (
    <Row icon="sign-out" disabled={change.isPending} onClick={() => void leave()}>
      <span className="text-destructive">Sair do grupo</span>
    </Row>
  );
}

function TextModal({
  kind,
  value: initial,
  loading,
  onClose,
  onSave,
}: {
  kind: 'subject' | 'description';
  value: string;
  loading: boolean;
  onClose: () => void;
  onSave: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState('');
  const title = kind === 'subject' ? 'Nome do grupo' : 'Descrição do grupo';
  const save = () => {
    if (kind === 'subject' && !value.trim()) return setError('Dê um nome ao grupo.');
    if (value.trim() === initial.trim()) return onClose();
    onSave(value.trim());
  };
  return (
    <Modal
      open
      size="narrow"
      className="wa-dialog"
      onClose={onClose}
      title={title}
      footer={<ModalActions onCancel={onClose} confirmLabel="Salvar" loading={loading} onConfirm={save} />}
    >
      <Field label={title} htmlFor="wa-group-text" error={error}>
        {kind === 'subject' ? (
          <TextInput
            id="wa-group-text"
            value={value}
            maxLength={100}
            invalid={!!error}
            onChange={(e) => setValue(e.target.value)}
          />
        ) : (
          <Textarea
            id="wa-group-text"
            value={value}
            maxLength={2048}
            rows={6}
            onChange={(e) => setValue(e.target.value)}
          />
        )}
      </Field>
    </Modal>
  );
}

function AddModal({ id, onClose }: { id: string; onClose: () => void }) {
  const toast = useToast();
  const change = useGroupChange(id);
  const people = usePeopleChoice();
  const [q, setQ] = useState('');
  const add = () =>
    change.mutate(
      {
        run: async () => {
          const { group, failed } = await api.post<{ group: Group; failed: NotAdded[] }>(
            `${groupPath(id)}/people`,
            { phones: people.list.map((p) => p.phone) },
          );
          if (failed.length) toast.warning(`Nem todos entraram. ${notAddedText(failed)}`);
          else toast.success(people.list.length === 1 ? 'Pessoa adicionada.' : 'Pessoas adicionadas.');
          return group;
        },
      },
      { onSuccess: onClose },
    );
  return (
    <Modal
      open
      size="narrow"
      unpadded
      className="wa-dialog"
      onClose={onClose}
      title="Adicionar membros"
      footer={
        <ModalActions
          onCancel={onClose}
          confirmLabel="Adicionar"
          loading={change.isPending}
          disabled={!people.list.length}
          onConfirm={add}
        />
      }
    >
      <div className="flex h-[min(60dvh,520px)] flex-col pt-3">
        <ChosenPeople people={people} />
        <People
          q={q}
          onSearch={setQ}
          number={null}
          pending={undefined}
          chosen={people.keys}
          onPick={people.toggle}
        />
      </div>
    </Modal>
  );
}
