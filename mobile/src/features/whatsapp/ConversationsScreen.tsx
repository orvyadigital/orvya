import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, type Href } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SearchField } from '@/components/Field';
import { headerIcons, useHeaderLeft } from '@/components/Header';
import { Icon } from '@/components/Icon';
import { SkeletonRows } from '@/components/Loading';
import { PressScale } from '@/components/PressScale';
import { ListHeader, PagedList } from '@/components/Screen';
import { SelectField } from '@/components/Select';
import { EmptyState, QueryView } from '@/components/States';
import { Page } from '@/components/Surface';
import type { SwipeAction } from '@/components/SwipeRow';
import { Tabs } from '@/components/Tabs';
import { usePerms } from '@/lib/auth';
import { haptics } from '@/lib/haptics';
import { useRefetchOnFocus } from '@/lib/lists';
import { useBackClose } from '@/lib/useBackClose';
import { colors, floatingShadow, space } from '@/theme';
import { refreshConversations, useConversations, useWhatsAppSummary } from './api';
import { ConversationRow, HOLD_SELECTS } from './ConversationRow';
import { boxCount, BOXES, canStart, isUnread, type ListBox } from './labels';
import { NewConversationSheet } from './NewConversationSheet';
import type { Conversation, Summary } from './types';
import { useConversationActions } from './useConversationActions';

const TITLE = 'WhatsApp';
const FAB = 56;
const open = (id: string) => router.push(`/conversas/${id}` as Href);

/** As conversas de WhatsApp do escritório que a pessoa atende. */
export function ConversationsScreen() {
  const perms = usePerms();
  const summary = useWhatsAppSummary();
  if (!perms.feature('whatsapp'))
    return (
      <Page>
        <Stack.Screen options={{ title: TITLE }} />
        <EmptyState
          title="O WhatsApp não está disponível"
          description="Este recurso não faz parte do plano do escritório."
        />
      </Page>
    );
  return (
    <Page>
      <Stack.Screen options={{ title: TITLE }} />
      <QueryView query={summary} loading={<SkeletonRows avatar />}>
        {(data) =>
          data.connections.length ? (
            <Inbox summary={data} />
          ) : (
            <EmptyState
              title={
                perms.can('admin.access')
                  ? 'Conecte o WhatsApp do escritório'
                  : 'Nenhum número liberado para você'
              }
              description={
                perms.can('admin.access')
                  ? 'A conexão é feita no Orvya pelo computador, em Configurações › Integrações. Depois, as conversas aparecem aqui.'
                  : 'Peça a um administrador para incluir você em um número de WhatsApp.'
              }
            />
          )
        }
      </QueryView>
    </Page>
  );
}

function Inbox({ summary }: { summary: Summary }) {
  const client = useQueryClient();
  const perms = usePerms();
  const insets = useSafeAreaInsets();
  const headerLeft = useHeaderLeft();
  const actions = useConversationActions(summary);
  const [box, setBox] = useState<ListBox>('ALL');
  /** Lista (etiqueta) escolhida; vale no lugar da caixa. */
  const [tagId, setTagId] = useState<string>();
  const [q, setQ] = useState('');
  const [number, setConnectionId] = useState<string | null>(null);
  // O número escolhido pode ter sido excluído: a lista volta a mostrar todos.
  const connectionId = summary.connections.some(({ id }) => id === number) ? number : null;
  const [starting, setStarting] = useState(false);
  const [marked, setMarked] = useState<string[]>([]);
  const list = useConversations({
    box: tagId ? 'ALL' : box,
    tagId,
    q: q || undefined,
    connectionId: connectionId ?? undefined,
  });
  useRefetchOnFocus(list.query);

  // A que saiu da lista (arquivada, lida, apagada) sai também da seleção.
  const selected = list.items.filter(({ id }) => marked.includes(id));
  const selecting = selected.length > 0;
  const stop = () => setMarked([]);
  useBackClose(selecting, stop);
  const toggle = (id: string) =>
    setMarked((now) => (now.includes(id) ? now.filter((other) => other !== id) : [...now, id]));

  const many = summary.connections.length > 1;
  const canCreate = !perms.readOnly && perms.can('records.create') && summary.connections.some(canStart);
  // Uma API anterior não manda as listas.
  const lists = summary.lists ?? [];
  const tabs = [
    ...BOXES.map(({ value, label }) => ({ value: value as string, label, count: boxCount(summary, value) })),
    ...lists.map(({ id, name }) => ({ value: `lista:${id}`, label: name, description: 'lista' })),
  ];
  const choose = (value: string) => {
    stop();
    if (value.startsWith('lista:')) return setTagId(value.slice(6));
    setTagId(undefined);
    setBox(value as ListBox);
  };

  const each = (action: (conversation: Conversation) => void) => () => {
    selected.forEach(action);
    stop();
  };
  const selectionBar = () => {
    const [only] = selected;
    const archived = selected.every(({ status }) => status === 'CLOSED');
    const pinned = selected.every((conversation) => conversation.pinned);
    const muted = selected.every((conversation) => conversation.muted);
    return headerIcons([
      {
        icon: 'pin',
        label: pinned ? 'Desafixar' : 'Fixar',
        hidden: selected.some(({ status }) => status === 'CLOSED'),
        onPress: each((conversation) => conversation.pinned === pinned && actions.togglePin(conversation)),
      },
      {
        icon: muted ? 'bell' : 'bell-slash',
        label: muted ? 'Reativar notificações' : 'Silenciar notificações',
        hidden: selected.length > 1,
        onPress: () => {
          stop();
          void actions.toggleMute(only);
        },
      },
      {
        icon: 'archive',
        label: archived ? 'Desarquivar' : 'Arquivar',
        hidden: !actions.canEdit,
        onPress: each((conversation) => void actions.archive(conversation)),
      },
      {
        icon: 'ellipsis-v',
        label: 'Mais opções',
        menu: {
          actions:
            selected.length > 1
              ? [
                  {
                    label: selected.some(isUnread) ? 'Marcar como lidas' : 'Marcar como não lidas',
                    icon: selected.some(isUnread) ? 'envelope-open' : 'envelope',
                    onPress: () => {
                      const unread = selected.some(isUnread);
                      each(
                        (conversation) =>
                          isUnread(conversation) === unread && actions.toggleRead(conversation),
                      )();
                    },
                  },
                ]
              : actions.menuOf(only).map((action) => ({
                  ...action,
                  onPress: () => {
                    stop();
                    action.onPress();
                  },
                })),
        },
      },
    ]);
  };

  const leadingOf = (conversation: Conversation): SwipeAction[] => [
    {
      label: isUnread(conversation) ? 'Lida' : 'Não lida',
      icon: isUnread(conversation) ? 'envelope-open' : 'envelope',
      color: colors.primary,
      onPress: () => actions.toggleRead(conversation),
    },
    ...(conversation.status === 'CLOSED'
      ? []
      : [
          {
            label: conversation.pinned ? 'Desafixar' : 'Fixar',
            icon: 'pin' as const,
            color: colors.gray,
            onPress: () => actions.togglePin(conversation),
          },
        ]),
  ];
  const trailingOf = (conversation: Conversation): SwipeAction[] => [
    {
      label: conversation.muted ? 'Reativar' : 'Silenciar',
      icon: conversation.muted ? 'bell' : 'bell-slash',
      color: colors.gray,
      onPress: () => void actions.toggleMute(conversation),
    },
    ...(actions.canEdit
      ? [
          {
            label: conversation.status === 'CLOSED' ? 'Desarquivar' : 'Arquivar',
            icon: 'archive' as const,
            color: colors.primary,
            onPress: () => void actions.archive(conversation),
          },
        ]
      : []),
  ];

  return (
    <View style={styles.fill}>
      <Stack.Screen
        options={
          selecting
            ? {
                title: String(selected.length),
                headerLeft: () => headerIcons([{ icon: 'times', label: 'Cancelar seleção', onPress: stop }]),
                headerRight: selectionBar,
              }
            : {
                title: TITLE,
                headerLeft,
                headerRight: () =>
                  headerIcons([
                    {
                      icon: 'plus',
                      label: 'Nova conversa',
                      // No Android, o botão fica embaixo, ao alcance do dedo.
                      hidden: !canCreate || HOLD_SELECTS,
                      onPress: () => setStarting(true),
                    },
                  ]),
              }
        }
      />
      <PagedList
        testID="conversas-whatsapp"
        list={list}
        extraData={[marked, summary]}
        onRefresh={() => refreshConversations(client)}
        skeleton={<SkeletonRows avatar />}
        contentStyle={canCreate && HOLD_SELECTS ? styles.aboveFab : undefined}
        header={
          <View>
            <ListHeader>
              <SearchField value={q} onSearch={setQ} label="Pesquisar nome ou telefone" />
            </ListHeader>
            <Tabs items={tabs} value={tagId ? `lista:${tagId}` : box} onChange={choose} />
            {many && (
              <ListHeader>
                <SelectField
                  value={connectionId}
                  onChange={setConnectionId}
                  clearLabel="Todos os números"
                  placeholder="Todos os números"
                  sheetTitle="Número do escritório"
                  options={summary.connections.map(({ id, name }) => ({ value: id, label: name }))}
                />
              </ListHeader>
            )}
          </View>
        }
        renderItem={(conversation, index) => (
          <ConversationRow
            conversation={conversation}
            number={
              many ? summary.connections.find(({ id }) => id === conversation.connectionId)?.name : undefined
            }
            last={index === list.items.length - 1}
            selected={marked.includes(conversation.id)}
            selecting={selecting}
            actions={actions.menuOf(conversation)}
            leading={leadingOf(conversation)}
            trailing={trailingOf(conversation)}
            onPress={() => (selecting ? toggle(conversation.id) : open(conversation.id))}
            onHold={() => {
              haptics.tap();
              toggle(conversation.id);
            }}
          />
        )}
        empty={
          q ? (
            <EmptyState
              illustration="filter"
              title="Nenhuma conversa encontrada"
              description="Procure pelo nome ou pelo telefone."
            />
          ) : (
            <EmptyState
              title={tagId ? 'Nenhuma conversa nesta lista' : BOXES.find(({ value }) => value === box)!.empty}
            />
          )
        }
      />
      {canCreate && HOLD_SELECTS && !selecting && (
        <View style={[styles.fab, { bottom: insets.bottom + space.lg }]}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Nova conversa"
            onPress={() => setStarting(true)}
            style={styles.fabButton}
          >
            <Icon name="comment-plus" size="button" color={colors.inverse} />
          </PressScale>
        </View>
      )}
      <NewConversationSheet
        open={starting}
        connections={summary.connections}
        onClose={() => setStarting(false)}
        onOpen={open}
      />
      {actions.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  aboveFab: { paddingBottom: FAB + space.xxl * 2 },
  fab: { position: 'absolute', right: space.lg },
  fabButton: {
    ...floatingShadow,
    width: FAB,
    height: FAB,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: colors.primary,
  },
});
