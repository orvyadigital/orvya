import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Button } from '@/components/Button';
import { TextField } from '@/components/Field';
import { LiquidGlass } from '@/components/Glass';
import { Icon, type IconName } from '@/components/Icon';
import { SkeletonRows } from '@/components/Loading';
import { MenuGroup, MenuRow, SwitchRow } from '@/components/Row';
import { ScrollScreen } from '@/components/Screen';
import { LookupSheet, OptionSheet } from '@/components/Select';
import { Sheet } from '@/components/Sheet';
import { Banner, QueryView } from '@/components/States';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { openForm } from '@/features/comum/context';
import { suggest } from '@/features/comum/lookups';
import { useMessageContext } from '@/features/mensagens/queries';
import { api, ApiError } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { colors, radius, space } from '@/theme';
import {
  refreshConversations,
  useConversation,
  useConversationPeople,
  useUpdateConversation,
  useWhatsAppSummary,
} from './api';
import { ContactAvatar } from './ContactAvatar';
import type { ConversationDetail } from './types';

/** Processos e atendimentos à mostra; o resto fica na ficha do contato. */
const SHOWN = 5;
const go = (href: string) => () => router.push(href as Href);

/** Quem está do outro lado: ficha, responsável, processo da conversa, processos e atendimentos do cliente. */
export function ContactScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useConversation(id);
  return (
    <>
      <Stack.Screen options={{ title: 'Dados do contato' }} />
      <QueryView query={query} loading={<SkeletonRows rows={6} />}>
        {(conversation) => <Details conversation={conversation} />}
      </QueryView>
    </>
  );
}

function Details({ conversation }: { conversation: ConversationDetail }) {
  const { id, name, phone, contact, matter, secrecy, assignedTo, suggestions } = conversation;
  const client = useQueryClient();
  const perms = usePerms();
  const summary = useWhatsAppSummary();
  const update = useUpdateConversation(id);
  const people = useConversationPeople(id, true);
  const context = useMessageContext(contact?.id ?? null);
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
  const [linking, setLinking] = useState<'contact' | 'matter' | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [creating, setCreating] = useState(false);

  const canEdit = !perms.readOnly && perms.can('records.create');
  // Processo em segredo de justiça que a pessoa não vê: só quem o acompanha troca o vínculo.
  const canEditMatter = canEdit && !(secrecy && matter && !matter.id);
  const aiMode = summary.data?.connections.find((one) => one.id === conversation.connectionId)?.aiMode;
  const matters = context.data?.matters ?? [];
  const origin = {
    contact: contact && { id: contact.id, label: contact.name },
    matter: matter?.id ? { id: matter.id, label: matter.title } : null,
  };
  const options = people.data ?? (assignedTo ? [assignedTo] : []);
  return (
    <ScrollScreen
      grouped
      onRefresh={() =>
        Promise.all([refreshConversations(client, id), context.refetch(), consultations.refetch()])
      }
    >
      <View style={styles.head}>
        <ContactAvatar conversation={conversation} size={96} />
        <Text variant="title" align="center" selectable>
          {name}
        </Text>
        <Text tone="muted" align="center" selectable>
          {[phone !== name && phone, contact?.isClient && 'Cliente'].filter(Boolean).join(' · ')}
        </Text>
        {!contact && !!conversation.profileName && (
          <Text variant="small" tone="muted">
            Nome no perfil do WhatsApp
          </Text>
        )}
      </View>
      {canEdit && (
        <View style={styles.tools}>
          {!contact && (
            <Tool icon="user-plus" label="Contato" spoken="Criar contato" onPress={() => setCreating(true)} />
          )}
          {perms.canCreateActivity('TASK') && (
            <Tool
              icon="check-square"
              label="Atividade"
              spoken="Criar atividade"
              onPress={() => openForm('/atividades/nova', origin, { tipo: 'TASK' })}
            />
          )}
          {contact && (
            <Tool
              icon="comments"
              label="Atendimento"
              spoken="Criar atendimento"
              onPress={() => openForm('/atendimentos/novo', origin)}
            />
          )}
        </View>
      )}

      {contact ? (
        <MenuGroup title="Contato">
          <MenuRow icon="user" label={contact.name} last={!canEdit} onPress={go(`/contatos/${contact.id}`)} />
          {canEdit && (
            <MenuRow icon="exchange" label="Trocar contato" last onPress={() => setLinking('contact')} />
          )}
        </MenuGroup>
      ) : (
        <MenuGroup
          title="Contato"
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
            <MenuRow icon="link" label="Já é contato" last onPress={() => setLinking('contact')} />
          ) : (
            !suggestions.length && <Note>Ainda não está nos contatos.</Note>
          )}
        </MenuGroup>
      )}

      <MenuGroup title="Atendimento da conversa">
        <MenuRow
          icon="user-check"
          label="Responsável"
          value={assignedTo?.name ?? 'Ninguém'}
          disabled={!canEdit || update.isPending}
          last={!(aiMode === 'AUTO' && !secrecy && conversation.status === 'OPEN')}
          onPress={() => setAssigning(true)}
        />
        {aiMode === 'AUTO' && !secrecy && conversation.status === 'OPEN' && (
          <SwitchRow
            icon="assistant"
            label="Orvya IA responde esta conversa"
            value={conversation.aiState !== 'HUMAN'}
            disabled={!canEdit || update.isPending}
            last
            onChange={(ai) => update.mutate({ ai })}
          />
        )}
      </MenuGroup>

      <MenuGroup title="Processo da conversa">
        {matter?.id ? (
          <MenuRow
            icon="gavel"
            label={matter.title}
            last={!canEditMatter}
            onPress={go(`/processos/${matter.id}`)}
          />
        ) : (
          <Note>{matter?.title ?? 'Nenhum processo vinculado.'}</Note>
        )}
        {canEditMatter && (
          <MenuRow
            icon={matter ? 'exchange' : 'link'}
            label={matter ? 'Trocar processo' : 'Vincular processo'}
            last={!matter}
            onPress={() => setLinking('matter')}
          />
        )}
        {canEditMatter && matter && (
          <MenuRow
            icon="times"
            label="Desvincular processo"
            hideArrow
            last
            disabled={update.isPending}
            onPress={() => update.mutate({ matterId: null })}
          />
        )}
      </MenuGroup>
      {secrecy && (
        <Banner tone="info">Segredo de justiça: o Orvya IA e a transcrição ficam desligados aqui.</Banner>
      )}

      {contact && (
        <MenuGroup title="Processos do cliente">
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
        </MenuGroup>
      )}
      {contact && (
        <MenuGroup title="Atendimentos">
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
        </MenuGroup>
      )}

      <OptionSheet
        open={assigning}
        onClose={() => setAssigning(false)}
        title="Responsável"
        options={options.map((one) => ({ value: one.id, label: one.name }))}
        value={assignedTo?.id ?? null}
        clearLabel="Sem responsável"
        onSelect={(assignedToId) => update.mutate({ assignedToId })}
      />
      <LookupSheet
        open={linking === 'contact'}
        onClose={() => setLinking(null)}
        title="Vincular contato"
        selectedIds={contact ? [contact.id] : []}
        onSelect={(one) => update.mutate({ contactId: one.id })}
        {...suggest('contact')}
      />
      <LookupSheet
        open={linking === 'matter'}
        onClose={() => setLinking(null)}
        title="Vincular processo"
        selectedIds={matter?.id ? [matter.id] : []}
        onSelect={(one) => update.mutate({ matterId: one.id })}
        {...suggest('matter')}
      />
      <CreateContactSheet
        open={creating}
        conversation={conversation}
        onClose={() => setCreating(false)}
        onCreated={(contactId) => update.mutate({ contactId })}
      />
    </ScrollScreen>
  );
}

/** O que se cria a partir da conversa: botões de vidro lado a lado, com o ícone em cima do nome, como os do WhatsApp. */
function Tool({
  icon,
  label,
  spoken,
  onPress,
}: {
  icon: IconName;
  label: string;
  /** O nome inteiro, para o leitor de tela. */
  spoken: string;
  onPress: () => void;
}) {
  return (
    <LiquidGlass style={styles.tool}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={spoken}
        onPress={onPress}
        style={({ pressed }) => [styles.toolPress, pressed && styles.toolPressed]}
      >
        <Icon name={icon} size="button" color={colors.link} />
        <Text variant="small" numberOfLines={1} maxFontSizeMultiplier={1.2}>
          {label}
        </Text>
      </Pressable>
    </LiquidGlass>
  );
}

const Note = ({ children }: { children: string }) => (
  <Text tone="muted" style={styles.note}>
    {children}
  </Text>
);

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
  const create = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>('/contacts', {
        kind: 'PERSON',
        name: name.trim(),
        isClient,
        phones: phone ? [{ type: 'WHATSAPP', number: phone }] : [],
      }),
    onSuccess: ({ id }) => {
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
  head: { alignItems: 'center', gap: space.xs, paddingVertical: space.md },
  tools: { flexDirection: 'row', gap: space.sm },
  tool: { flex: 1, borderRadius: radius.card, borderCurve: 'continuous' },
  toolPress: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.xs,
    minHeight: 68,
    paddingHorizontal: space.xs,
  },
  toolPressed: { opacity: 0.6 },
  note: { padding: space.lg, color: colors.muted },
  fields: { gap: space.lg, paddingHorizontal: space.lg, paddingBottom: space.md },
});
