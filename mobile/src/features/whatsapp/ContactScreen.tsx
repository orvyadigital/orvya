import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, ScrollView, StyleSheet } from 'react-native';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { SkeletonRows } from '@/components/Loading';
import { MenuGroup, MenuRow, SwitchRow } from '@/components/Row';
import { LookupSheet } from '@/components/Select';
import { Sheet } from '@/components/Sheet';
import { QueryView } from '@/components/States';
import { useToast } from '@/components/Toast';
import { openForm } from '@/features/comum/context';
import { suggest } from '@/features/comum/lookups';
import { OpenItems } from '@/features/contatos/OpenItems';
import { chargeText } from '@/features/contatos/overview';
import { useContact, useContactPeek } from '@/features/contatos/queries';
import { useMessageContext } from '@/features/mensagens/queries';
import { api, ApiError } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { money } from '@/lib/format';
import { goBack } from '@/lib/navigation';
import { space } from '@/theme';
import { PickGroupSheet } from './AddPeopleSheet';
import { refreshConversations, useConversation, useUpdateConversation, useWhatsAppSummary } from './api';
import { ContactAvatar } from './ContactAvatar';
import { AssignRows, CareGroups, MatterGroup, MuteRow } from './ConversationCare';
import { fillDraft } from './drafts';
import { hasGroups } from './groups';
import { GroupScreen } from './GroupScreen';
import { InfoGroup, InfoHead, InfoScreen, InfoTiles, Note, PersonRow } from './InfoParts';
import { canSend } from './labels';
import { NewGroupSheet } from './NewGroupSheet';
import type { ConversationDetail } from './types';
import { useConversationActions } from './useConversationActions';

/** Processos e atendimentos à mostra; o resto fica na ficha do contato. */
const SHOWN = 5;
const TITLE = 'Dados do contato';
const go = (href: string) => () => router.push(href as Href);

/** Quem está do outro lado: a pessoa ou, num grupo, os dados dele. */
export function ContactScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useConversation(id);
  const conversation = query.data;
  if (!conversation)
    return (
      <InfoScreen title={TITLE}>
        <QueryView query={query} loading={<SkeletonRows rows={6} />}>
          {() => null}
        </QueryView>
      </InfoScreen>
    );
  // Uma API anterior não descreve os grupos: vale a tela de sempre.
  return conversation.isGroup && conversation.group ? (
    <GroupScreen conversation={conversation} />
  ) : (
    <Details conversation={conversation} />
  );
}

function Details({ conversation }: { conversation: ConversationDetail }) {
  const { id, name, phone, contact, matter, suggestions, isGroup } = conversation;
  const client = useQueryClient();
  const perms = usePerms();
  const toast = useToast();
  const summary = useWhatsAppSummary();
  const update = useUpdateConversation(id);
  const context = useMessageContext(contact?.id ?? null);
  const peek = useContactPeek(contact?.id ?? null);
  const actions = useConversationActions(summary.data, () => router.dismissTo('/conversas' as Href));
  const care = actions.careOf(conversation);
  const consultations = useQuery({
    queryKey: ['consultations', 'whatsapp', contact?.id],
    queryFn: ({ signal }) =>
      api.get<{ items: { id: string; subject: string }[] }>(
        '/consultations',
        { clientId: contact?.id, limit: SHOWN },
        { signal },
      ),
    enabled: !!contact,
  });
  const [linking, setLinking] = useState(false);
  const [creating, setCreating] = useState(false);
  const [grouping, setGrouping] = useState<'new' | 'add' | null>(null);

  const canEdit = !perms.readOnly && perms.can('records.create');
  /** Só quem pode mudar o cadastro vê "Editar". */
  const card = useContact(contact?.id ?? '', !!contact && canEdit);
  const connections = summary.data?.connections ?? [];
  const groups = !!phone && !isGroup && canEdit && connections.some((one) => hasGroups(one) && canSend(one));
  const matters = context.data?.matters ?? [];
  const origin = {
    contact: contact && { id: contact.id, label: contact.name },
    matter: matter?.id ? { id: matter.id, label: matter.title } : null,
  };
  const call = () =>
    void Linking.openURL(`tel:${phone!.trim().startsWith('+') ? '+' : ''}${phone!.replace(/\D/g, '')}`).catch(
      () => toast.error('Este aparelho não faz ligações.'),
    );
  return (
    <InfoScreen
      title={TITLE}
      name={name}
      action={
        contact && canEdit && card.data?.canEdit
          ? {
              title: 'Editar',
              spoken: 'Editar contato',
              onPress: go(`/contatos/${contact.id}/editar?de=conversa`),
            }
          : undefined
      }
      onRefresh={() =>
        Promise.all([
          refreshConversations(client, id),
          // Sem contato, não há o que buscar dele.
          ...(contact ? [context.refetch(), consultations.refetch(), peek.refetch()] : []),
        ])
      }
    >
      <InfoHead
        photo={<ContactAvatar conversation={conversation} size={120} />}
        name={name}
        detail={[phone !== name && phone, contact?.isClient && 'Cliente'].filter(Boolean).join(' · ')}
        note={!contact && !isGroup && conversation.profileName ? 'Nome no perfil do WhatsApp' : undefined}
      />
      <InfoTiles
        items={[
          { icon: 'phone', label: 'Ligar', hidden: !phone || !!isGroup, onPress: call },
          {
            icon: 'check-square',
            label: 'Atividade',
            spoken: 'Criar atividade',
            hidden: !canEdit || !perms.canCreateActivity('TASK'),
            onPress: () => openForm('/atividades/nova', origin, { tipo: 'TASK' }),
          },
          {
            icon: 'comments',
            label: 'Atendimento',
            spoken: 'Criar atendimento',
            hidden: !canEdit || !contact,
            onPress: () => openForm('/atendimentos/novo', origin),
          },
          {
            icon: 'user-plus',
            label: 'Contato',
            spoken: 'Criar contato',
            hidden: !canEdit || !!contact || !!isGroup,
            onPress: () => setCreating(true),
          },
        ]}
      />

      {contact ? (
        <InfoGroup>
          <MenuRow
            icon="user"
            label="Ficha do contato"
            value={contact.name === name ? undefined : contact.name}
            last={!canEdit}
            onPress={go(`/contatos/${contact.id}`)}
          />
          {canEdit && (
            <MenuRow icon="exchange" label="Trocar contato" last onPress={() => setLinking(true)} />
          )}
        </InfoGroup>
      ) : (
        <InfoGroup
          footer={
            suggestions.length > 1
              ? 'Mais de um contato tem este telefone. Escolha qual é.'
              : suggestions.length
                ? 'Este contato tem o mesmo telefone. Toque para vincular.'
                : undefined
          }
        >
          {suggestions.map((one, index) => (
            <MenuRow
              key={one.id}
              icon="user"
              label={one.name}
              last={!canEdit && index === suggestions.length - 1}
              disabled={!canEdit || update.isPending}
              onPress={() => update.mutate({ contactId: one.id })}
            />
          ))}
          {canEdit ? (
            <MenuRow icon="link" label="Já é contato" last onPress={() => setLinking(true)} />
          ) : (
            !suggestions.length && <Note>Ainda não está nos contatos.</Note>
          )}
        </InfoGroup>
      )}

      <InfoGroup>
        <MuteRow conversation={conversation} onPress={care.mute.onPress} />
        <AssignRows conversation={conversation} onLists={care.lists} />
      </InfoGroup>
      <MatterGroup conversation={conversation} />

      {contact && (
        <InfoGroup title="Processos do cliente">
          {matters.slice(0, SHOWN).map((one, index) => (
            <MenuRow
              key={one.id}
              icon="gavel"
              label={one.title}
              last={matters.length <= SHOWN && index === matters.length - 1}
              onPress={go(`/processos/${one.id}`)}
            />
          ))}
          {!matters.length && <Note>{context.isPending ? 'Carregando…' : 'Nenhum processo.'}</Note>}
          {matters.length > SHOWN && (
            <MenuRow icon="user" label="Ver todos na ficha" last onPress={go(`/contatos/${contact.id}`)} />
          )}
        </InfoGroup>
      )}
      {contact && (
        <InfoGroup title="Atendimentos">
          {consultations.data?.items.map((one, index, all) => (
            <MenuRow
              key={one.id}
              icon="comments"
              label={one.subject}
              last={index === all.length - 1}
              onPress={go(`/atendimentos/${one.id}`)}
            />
          ))}
          {!consultations.data?.items.length && (
            <Note>{consultations.isPending ? 'Carregando…' : 'Nenhum atendimento.'}</Note>
          )}
        </InfoGroup>
      )}

      {contact && peek.data && (
        <OpenItems
          peek={peek.data}
          hideChat
          chargeMenu={(charge) =>
            charge.chargeUrl && canEdit
              ? {
                  actions: [
                    {
                      label: 'Colocar o link na mensagem',
                      icon: 'message-dots',
                      onPress: () => {
                        fillDraft(id, chargeText(charge, money));
                        goBack();
                      },
                    },
                    {
                      label: 'Abrir cobrança',
                      icon: 'receipt',
                      onPress: go(`/financeiro/lancamentos/${charge.id}`),
                    },
                  ],
                }
              : undefined
          }
        />
      )}

      {groups && (
        <InfoGroup title="Grupos">
          <PersonRow
            icon="users"
            label={`Criar grupo com ${firstNameOf(name)}`}
            onPress={() => setGrouping('new')}
          />
          <PersonRow icon="user-plus" label="Adicionar ao grupo" last onPress={() => setGrouping('add')} />
        </InfoGroup>
      )}

      <CareGroups conversation={conversation} care={care} />

      <LookupSheet
        open={linking}
        onClose={() => setLinking(false)}
        title="Vincular contato"
        selectedIds={contact ? [contact.id] : []}
        onSelect={(one) => update.mutate({ contactId: one.id })}
        {...suggest('contact')}
      />
      <CreateContactSheet
        open={creating}
        conversation={conversation}
        onClose={() => setCreating(false)}
        onCreated={(contactId) => update.mutate({ contactId })}
      />
      {groups && (
        <>
          <NewGroupSheet
            open={grouping === 'new'}
            connections={connections}
            connectionId={conversation.connectionId}
            people={[{ name, phone }]}
            onClose={() => setGrouping(null)}
            onOpen={(opened) => router.push(`/conversas/${opened}` as Href)}
          />
          <PickGroupSheet
            open={grouping === 'add'}
            phone={phone}
            name={name}
            onClose={() => setGrouping(null)}
          />
        </>
      )}
      {actions.sheet}
    </InfoScreen>
  );
}

/** "Criar grupo com Ana": o primeiro nome basta. Um telefone no lugar do nome fica inteiro. */
const firstNameOf = (name: string) => (/\p{L}/u.test(name) ? name.trim().split(/\s+/)[0] : name);

/** Criação em um passo: nome e telefone já vêm da conversa; o resto se completa depois, na ficha. */
function CreateContactSheet({
  open,
  conversation: { profileName, phone },
  onClose,
  onCreated,
}: {
  open: boolean;
  conversation: ConversationDetail;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const client = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState(profileName ?? '');
  const [isClient, setIsClient] = useState(false);
  const [error, setError] = useState<string>();
  const intent = useRef({ payload: '', key: '' });
  const create = useMutation({
    mutationFn: () => {
      const body = {
        kind: 'PERSON',
        name: name.trim(),
        isClient,
        phones: phone ? [{ type: 'WHATSAPP', number: phone }] : [],
      };
      // Repetido com a mesma chave depois de uma resposta perdida, o pedido traz o contato já criado, e não outro.
      const payload = JSON.stringify(body);
      if (intent.current.payload !== payload) intent.current = { payload, key: randomUUID() };
      return api.post<{ id: string }>('/contacts', body, {
        headers: { 'Idempotency-Key': intent.current.key },
      });
    },
    onSuccess: ({ id }) => {
      intent.current = { payload: '', key: '' };
      void client.invalidateQueries({ queryKey: ['contacts'] });
      toast.success('Contato criado.');
      onClose();
      onCreated(id);
    },
    onError: (failure) => {
      if (failure instanceof ApiError) setError(failure.fieldErrors.name);
      toast.error(failure);
    },
  });
  return (
    <Sheet
      open={open}
      onClose={onClose}
      locked={create.isPending}
      title="Criar contato"
      footer={
        <Button
          title="Criar"
          size="lg"
          style={styles.fill}
          loading={create.isPending}
          onPress={() => (name.trim() ? create.mutate() : setError('Obrigatório'))}
        />
      }
    >
      <ScrollView bounces={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.fields}>
        <TextField
          label="Nome"
          required
          value={name}
          maxLength={200}
          error={error}
          onChangeText={(text) => {
            setName(text);
            setError(undefined);
          }}
        />
        {!!phone && <TextField label="WhatsApp" value={phone} disabled onChangeText={() => undefined} />}
        <MenuGroup>
          <SwitchRow label="Já é cliente do escritório" value={isClient} onChange={setIsClient} last />
        </MenuGroup>
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  fields: { gap: space.lg, paddingHorizontal: space.lg, paddingBottom: space.md },
});
