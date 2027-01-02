import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { SearchField, TextArea, TextField } from '@/components/Field';
import { Icon } from '@/components/Icon';
import { SkeletonRows } from '@/components/Loading';
import { Menu, visibleActions, type MenuAction } from '@/components/Menu';
import { MenuRow, SwitchRow } from '@/components/Row';
import { Sheet } from '@/components/Sheet';
import { ErrorState } from '@/components/States';
import { useToast } from '@/components/Toast';
import { openForm } from '@/features/comum/context';
import { useCopy } from '@/features/publicacoes/useCopy';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { confirm, confirmDiscard } from '@/lib/dialogs';
import { appendFile, pickPhotos, takePhoto, type PickedFile } from '@/lib/files';
import { date } from '@/lib/format';
import { colors, size, space } from '@/theme';
import { AddPeopleSheet } from './AddPeopleSheet';
import { keys, refreshConversations, startConversation, useWhatsAppSummary } from './api';
import { ContactAvatar, PersonAvatar } from './ContactAvatar';
import { AssignRows, CareGroups, MatterGroup, MuteRow } from './ConversationCare';
import { FormattedText } from './FormattedText';
import {
  DESCRIPTION_MAX,
  groupPath,
  matchMembers,
  membersLabel,
  SUBJECT_MAX,
  useGroup,
  useGroupChange,
  type Group,
  type GroupSettings,
  type JoinRequest,
  type Participant,
} from './groups';
import { ActionRow, InfoGroup, InfoHead, InfoScreen, InfoTiles, Note, PersonRow } from './InfoParts';
import type { ConversationDetail } from './types';
import { useConversationActions } from './useConversationActions';

const TITLE = 'Dados do grupo';
/** Membros à mostra; os outros vêm com "Ver todos" ou com a pesquisa. */
const FIRST = 10;
const go = (href: string) => router.push(href as Href);

/** Dados do grupo: a foto, o nome, a descrição, quem participa e o que o número do escritório pode mudar nele. */
export function GroupScreen({ conversation }: { conversation: ConversationDetail }) {
  const { id, name } = conversation;
  const client = useQueryClient();
  const query = useGroup(id);
  const group = query.data;
  const refresh = () =>
    Promise.all([
      refreshConversations(client, id),
      // Puxar a tela lê o grupo de novo no WhatsApp, e não o que o Orvya guardou.
      api
        .get<Group>(groupPath(id), { refresh: '1' })
        .then((fresh) => client.setQueryData(keys.group(id), fresh))
        .catch(() => undefined),
    ]);
  return group ? (
    <Details conversation={conversation} group={group} onRefresh={refresh} />
  ) : (
    <InfoScreen title={TITLE} name={name} onRefresh={refresh}>
      <InfoHead photo={<ContactAvatar conversation={conversation} size={120} />} name={name} detail="Grupo" />
      {query.isError ? (
        <ErrorState compact error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <SkeletonRows rows={6} />
      )}
    </InfoScreen>
  );
}

function Details({
  conversation,
  group,
  onRefresh,
}: {
  conversation: ConversationDetail;
  group: Group;
  onRefresh: () => Promise<unknown>;
}) {
  const { id, matter } = conversation;
  const perms = usePerms();
  const { data: summary } = useWhatsAppSummary();
  const change = useGroupChange(id);
  const actions = useConversationActions(summary, () => router.dismissTo('/conversas' as Href));
  const [editing, setEditing] = useState<'subject' | 'description' | null>(null);
  const [adding, setAdding] = useState(false);
  const canEdit = !perms.readOnly && perms.can('records.create');
  const edits = canEdit && group.can.edit;
  const manages = canEdit && group.can.manage;
  const name = group.subject ?? conversation.name;
  const patch = (body: Partial<GroupSettings> | { subject?: string; description?: string }, done?: string) =>
    change.mutateAsync({ run: () => api.patch<Group>(groupPath(id), body), done });
  const created = group.createdAt
    ? `Grupo criado${group.createdBy ? ` por ${group.createdBy}` : ''} em ${date(group.createdAt)}.`
    : undefined;
  return (
    <InfoScreen
      title={TITLE}
      name={name}
      onRefresh={onRefresh}
      action={
        edits
          ? { title: 'Editar', spoken: 'Editar o nome do grupo', onPress: () => setEditing('subject') }
          : undefined
      }
    >
      <InfoHead
        photo={<GroupPhoto conversation={conversation} editable={edits} />}
        name={name}
        detail={`Grupo · ${membersLabel(group.size)}`}
        note={group.left ? 'O número do escritório não faz mais parte deste grupo.' : undefined}
      />
      <InfoTiles
        items={[
          {
            icon: 'user-plus',
            label: 'Adicionar',
            spoken: 'Adicionar membros',
            hidden: !canEdit || !group.can.add,
            onPress: () => setAdding(true),
          },
          {
            icon: 'check-square',
            label: 'Atividade',
            spoken: 'Criar atividade',
            hidden: !canEdit || !perms.canCreateActivity('TASK'),
            onPress: () =>
              openForm(
                '/atividades/nova',
                { contact: null, matter: matter?.id ? { id: matter.id, label: matter.title } : null },
                { tipo: 'TASK' },
              ),
          },
        ]}
      />

      <InfoGroup footer={created}>
        {group.description ? (
          <Pressable
            accessibilityRole={edits ? 'button' : undefined}
            accessibilityLabel={`Descrição do grupo: ${group.description}`}
            accessibilityHint={edits ? 'Muda a descrição' : undefined}
            disabled={!edits}
            onPress={() => setEditing('description')}
            style={({ pressed }) => [styles.description, pressed && styles.pressed]}
          >
            <FormattedText text={group.description} />
          </Pressable>
        ) : edits ? (
          <ActionRow label="Adicionar descrição ao grupo" last onPress={() => setEditing('description')} />
        ) : (
          <Note>Sem descrição.</Note>
        )}
      </InfoGroup>

      <InfoGroup>
        <MuteRow conversation={conversation} onPress={() => void actions.toggleMute(conversation)} />
        <AssignRows conversation={conversation} onLists={actions.careOf(conversation).lists} />
      </InfoGroup>
      <MatterGroup conversation={conversation} />

      {manages && (
        <Permissions
          settings={group.settings}
          busy={change.isPending}
          onChange={(settings) => void patch(settings).catch(() => undefined)}
        />
      )}
      {manages && <Requests id={id} />}
      <Members
        conversation={conversation}
        group={group}
        canEdit={canEdit}
        onAdd={canEdit && group.can.add ? () => setAdding(true) : undefined}
      />
      {manages && <Invite id={id} name={name} />}

      <CareGroups
        conversation={conversation}
        care={actions.careOf(conversation)}
        extra={
          !group.left && !perms.readOnly && perms.can('records.editOthers')
            ? {
                label: 'Sair do grupo',
                onPress: async () => {
                  const sure = await confirm({
                    title: `Sair de “${name}”?`,
                    message:
                      'O número do escritório sai do grupo no WhatsApp, para todas as pessoas do escritório. As mensagens já recebidas continuam aqui. Para voltar, alguém do grupo precisa adicionar o número ou enviar o convite.',
                    confirmLabel: 'Sair do grupo',
                    destructive: true,
                  });
                  if (sure)
                    change.mutate({
                      run: () => api.post<Group>(`${groupPath(id)}/leave`),
                      done: 'O número saiu do grupo.',
                    });
                },
              }
            : undefined
        }
      />

      <TextSheet
        kind={editing}
        value={(editing === 'subject' ? group.subject : group.description) ?? ''}
        saving={change.isPending}
        onClose={() => setEditing(null)}
        onSave={(value) =>
          void patch({ [editing ?? 'subject']: value })
            .then(() => setEditing(null))
            .catch(() => undefined)
        }
      />
      <AddPeopleSheet open={adding} id={id} group={group} onClose={() => setAdding(false)} />
      {actions.sheet}
    </InfoScreen>
  );
}

/** A foto do grupo; para quem pode mudá-la, o toque abre as opções. */
function GroupPhoto({ conversation, editable }: { conversation: ConversationDetail; editable: boolean }) {
  const { id, photoAt } = conversation;
  const change = useGroupChange(id);
  const toast = useToast();
  const photo = <ContactAvatar conversation={conversation} size={120} />;
  if (!editable) return photo;
  const put = (pick: () => Promise<PickedFile[]>) => async () => {
    const [file] = await pick().catch((error: unknown) => {
      toast.error(error);
      return [];
    });
    if (!file) return;
    const form = new FormData();
    appendFile(form, 'file', file);
    change.mutate({
      run: () => api.upload<Group>(`${groupPath(id)}/photo`, form, file.size),
      done: 'Foto do grupo atualizada.',
    });
  };
  return (
    <Menu
      disabled={change.isPending}
      busy={change.isPending}
      accessibilityLabel="Foto do grupo"
      menu={{
        actions: [
          {
            label: photoAt ? 'Trocar a foto' : 'Escolher uma foto',
            icon: 'image',
            onPress: () => void put(() => pickPhotos({ square: true, multiple: false }))(),
          },
          {
            label: 'Tirar uma foto',
            icon: 'camera',
            onPress: () => void put(() => takePhoto({ square: true, purpose: 'fotografar o grupo' }))(),
          },
          {
            label: 'Remover a foto',
            icon: 'trash-alt',
            destructive: true,
            hidden: !photoAt,
            onPress: () =>
              change.mutate({
                run: () => api.del<Group>(`${groupPath(id)}/photo`),
                done: 'O grupo está sem foto.',
              }),
          },
        ],
      }}
    >
      <View style={change.isPending && styles.busy}>
        {photo}
        <View style={styles.camera}>
          <Icon name="camera" color={colors.link} />
        </View>
      </View>
    </Menu>
  );
}

/** O que os membros podem fazer. Só quem administra o grupo vê e muda. */
function Permissions({
  settings,
  busy,
  onChange,
}: {
  settings: GroupSettings;
  busy: boolean;
  onChange: (patch: Partial<GroupSettings>) => void;
}) {
  const { infoAdminsOnly, messagesAdminsOnly, membersCanAdd, membersCanShareHistory, approvalRequired } =
    settings;
  return (
    <>
      <InfoGroup title="Os membros podem">
        <SwitchRow
          label="Editar os dados do grupo"
          value={!infoAdminsOnly}
          disabled={busy}
          onChange={(on) => onChange({ infoAdminsOnly: !on })}
        />
        <SwitchRow
          label="Enviar mensagens"
          value={!messagesAdminsOnly}
          disabled={busy}
          onChange={(on) => onChange({ messagesAdminsOnly: !on })}
        />
        <SwitchRow
          label="Adicionar outras pessoas"
          value={membersCanAdd}
          disabled={busy}
          onChange={(on) => onChange({ membersCanAdd: on })}
        />
        <SwitchRow
          label="Enviar o histórico a quem entra"
          value={membersCanShareHistory}
          disabled={busy}
          last
          onChange={(on) => onChange({ membersCanShareHistory: on })}
        />
      </InfoGroup>
      <InfoGroup title="Os administradores podem">
        <SwitchRow
          label="Aprovar novos membros"
          value={approvalRequired}
          disabled={busy}
          last
          onChange={(on) => onChange({ approvalRequired: on })}
        />
      </InfoGroup>
    </>
  );
}

/** O link só é pedido ao WhatsApp quando alguém quer usá-lo. */
function Invite({ id, name }: { id: string; name: string }) {
  const copy = useCopy();
  const toast = useToast();
  const path = `${groupPath(id)}/link`;
  const link = useMutation({
    mutationFn: ({ renew }: { renew?: boolean; done: (link: string) => unknown }) =>
      renew ? api.post<{ link: string }>(path) : api.get<{ link: string }>(path),
    onSuccess: (found, { done }) => void done(found.link),
    onError: (error) => void toast.error(error),
  });
  const renew = async () => {
    const sure = await confirm({
      title: 'Redefinir o link de convite?',
      message: 'O link atual para de funcionar, e quem o recebeu não entra mais por ele.',
      confirmLabel: 'Redefinir',
      destructive: true,
    });
    if (sure)
      link.mutate({
        renew: true,
        done: (fresh) => copy(fresh, 'Link novo copiado. O anterior não funciona mais.'),
      });
  };
  return (
    <InfoGroup title="Link de convite">
      <MenuRow
        icon="copy"
        label="Copiar o link"
        hideArrow
        disabled={link.isPending}
        onPress={() => link.mutate({ done: (found) => copy(found, 'Link de convite copiado.') })}
      />
      <MenuRow
        icon="share-alt"
        label="Compartilhar o link"
        hideArrow
        disabled={link.isPending}
        onPress={() =>
          link.mutate({
            done: (found) =>
              Share.share({ message: `Entre no grupo “${name}” no WhatsApp: ${found}` }).catch(
                () => undefined,
              ),
          })
        }
      />
      <MenuRow
        icon="exchange"
        label="Redefinir o link"
        hideArrow
        last
        disabled={link.isPending}
        onPress={() => void renew()}
      />
    </InfoGroup>
  );
}

/** Quem pediu para entrar, quando os administradores aprovam cada pessoa. */
function Requests({ id }: { id: string }) {
  const client = useQueryClient();
  const toast = useToast();
  const path = `${groupPath(id)}/requests`;
  const queryKey = [...keys.group(id), 'requests'];
  const { data } = useQuery({
    queryKey,
    queryFn: ({ signal }) => api.get<{ items: JoinRequest[] }>(path, undefined, { signal }),
    staleTime: 60_000,
    retry: false,
  });
  const answer = useMutation({
    mutationFn: (body: { id: string; approve: boolean }) => api.post<{ items: JoinRequest[] }>(path, body),
    onSuccess: (left) => {
      client.setQueryData(queryKey, left);
      void client.invalidateQueries({ queryKey: keys.group(id), exact: true });
    },
    onError: (error) => void toast.error(error),
  });
  const items = data?.items ?? [];
  if (!items.length) return null;
  return (
    <InfoGroup title={items.length === 1 ? '1 pedido para entrar' : `${items.length} pedidos para entrar`}>
      {items.map((request, index) => (
        <PersonRow
          key={request.id}
          leading={<PersonAvatar id={request.id} name={request.name} size={size.control} />}
          label={request.name}
          detail={request.phone}
          last={index === items.length - 1}
          trailing={
            <View style={styles.answers}>
              <Button
                title="Recusar"
                accessibilityLabel={`Recusar ${request.name}`}
                size="sm"
                variant="neutral"
                disabled={answer.isPending}
                onPress={() => answer.mutate({ id: request.id, approve: false })}
              />
              <Button
                title="Aprovar"
                accessibilityLabel={`Aprovar ${request.name}`}
                size="sm"
                disabled={answer.isPending}
                onPress={() => answer.mutate({ id: request.id, approve: true })}
              />
            </View>
          }
        />
      ))}
    </InfoGroup>
  );
}

function Members({
  conversation: { id, connectionId },
  group,
  canEdit,
  onAdd,
}: {
  conversation: ConversationDetail;
  group: Group;
  canEdit: boolean;
  onAdd?: () => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const change = useGroupChange(id);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const talk = useMutation({
    mutationFn: (phone: string) => startConversation({ connectionId, phone }),
    onSuccess: (conversation) => {
      client.setQueryData(keys.detail(conversation.id), conversation);
      void client.invalidateQueries({ queryKey: keys.lists });
      go(`/conversas/${conversation.id}`);
    },
    onError: (error) => void toast.error(error),
  });
  const { participants } = group;
  const found = matchMembers(participants, q);
  const shown = q.trim() || all ? found : found.slice(0, FIRST);
  const rest = found.length - shown.length;
  const act = (person: Participant, action: 'remove' | 'promote' | 'demote', done: string) =>
    change.mutate({ run: () => api.post<Group>(`${groupPath(id)}/person`, { id: person.id, action }), done });
  const manages = canEdit && group.can.manage;
  const actionsOf = (person: Participant): MenuAction[] => [
    {
      label: 'Conversar',
      icon: 'message-dots',
      hidden: !canEdit || !person.number,
      onPress: () => talk.mutate(person.number!),
    },
    {
      label: 'Abrir a ficha do contato',
      icon: 'user',
      hidden: !person.contactId,
      onPress: () => go(`/contatos/${person.contactId}`),
    },
    {
      label: 'Tornar administrador do grupo',
      icon: 'user-check',
      hidden: !manages || person.role !== 'MEMBER',
      onPress: () => act(person, 'promote', `${person.name} agora é administrador do grupo.`),
    },
    {
      label: 'Remover como administrador',
      icon: 'user-slash',
      hidden: !manages || person.role !== 'ADMIN',
      onPress: () => act(person, 'demote', `${person.name} não é mais administrador do grupo.`),
    },
    {
      label: 'Remover do grupo',
      icon: 'trash-alt',
      destructive: true,
      hidden: !manages || person.role === 'OWNER',
      onPress: async () => {
        const sure = await confirm({
          title: `Remover ${person.name}?`,
          message: `A pessoa sai do grupo ${group.subject ?? ''} e deixa de receber as mensagens dele.`,
          confirmLabel: 'Remover',
          destructive: true,
        });
        if (sure) act(person, 'remove', `${person.name} saiu do grupo.`);
      },
    },
  ];
  return (
    <InfoGroup title={membersLabel(group.size)}>
      {participants.length > FIRST && (
        <SearchField value={q} onSearch={setQ} label="Pesquisar membro" style={styles.search} />
      )}
      {onAdd && !q.trim() && (
        <PersonRow
          icon="user-plus"
          label="Adicionar membros"
          tone="primary"
          last={!shown.length}
          onPress={onAdd}
        />
      )}
      {shown.map((person, index) => {
        const menu = { actions: person.me ? [] : actionsOf(person) };
        const admin = person.role !== 'MEMBER';
        const acts = visibleActions(menu).length > 0;
        const row = (
          <PersonRow
            leading={
              <PersonAvatar id={person.id} name={person.me ? null : person.name} size={size.control} />
            }
            label={person.name}
            detail={person.phone}
            last={index === shown.length - 1 && !rest}
            drawn={acts}
            trailing={admin ? <Badge>Administrador</Badge> : undefined}
          />
        );
        if (!acts) return <View key={person.id}>{row}</View>;
        return (
          <Menu
            key={person.id}
            menu={menu}
            disabled={change.isPending || talk.isPending}
            accessibilityLabel={[person.name, person.phone, admin && 'administrador do grupo']
              .filter(Boolean)
              .join(', ')}
          >
            {row}
          </Menu>
        );
      })}
      {!!q.trim() && !found.length && <Note>Nenhum membro encontrado.</Note>}
      {rest > 0 && <ActionRow label={`Ver todos (mais ${rest})`} last onPress={() => setAll(true)} />}
    </InfoGroup>
  );
}

/** Nome ou descrição do grupo. */
function TextSheet({
  kind,
  value,
  saving,
  onClose,
  onSave,
}: {
  /** Vazio: folha fechada. */
  kind: 'subject' | 'description' | null;
  value: string;
  saving: boolean;
  onClose: () => void;
  onSave: (value: string) => void;
}) {
  const [shown, setShown] = useState(kind);
  const [text, setText] = useState(value);
  const [error, setError] = useState<string>();
  const [last, setLast] = useState(kind);
  if (kind !== last) {
    setLast(kind);
    if (kind) {
      setShown(kind);
      setText(value);
      setError(undefined);
    }
  }
  const subject = shown !== 'description';
  const label = subject ? 'Nome do grupo' : 'Descrição do grupo';
  const save = () => {
    if (subject && !text.trim()) return setError('Dê um nome ao grupo.');
    if (text.trim() === value.trim()) return onClose();
    onSave(text.trim());
  };
  const dismiss = async () => {
    if (text.trim() !== value.trim() && !(await confirmDiscard())) return;
    onClose();
  };
  const field = {
    accessibilityLabel: label,
    value: text,
    error,
    onChangeText: (next: string) => {
      setText(next);
      setError(undefined);
    },
  };
  return (
    <Sheet
      open={!!kind}
      onClose={() => void dismiss()}
      locked={saving}
      title={label}
      footer={<Button title="Salvar" size="lg" style={styles.fill} loading={saving} onPress={save} />}
    >
      <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
        {subject ? (
          <TextField {...field} maxLength={SUBJECT_MAX} />
        ) : (
          <TextArea {...field} maxLength={DESCRIPTION_MAX} />
        )}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  fields: { gap: space.lg, paddingHorizontal: space.lg, paddingBottom: space.md },
  description: { padding: space.lg },
  pressed: { backgroundColor: colors.pressed },
  busy: { opacity: 0.6 },
  camera: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: colors.pill,
  },
  search: { margin: space.md },
  answers: { flexDirection: 'row', gap: space.sm },
});
