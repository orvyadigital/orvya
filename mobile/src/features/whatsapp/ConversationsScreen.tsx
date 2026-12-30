import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useScrollToTop, type Href } from 'expo-router';
import { useRef, useState } from 'react';
import { Platform, StyleSheet, View, type FlatList } from 'react-native';
import { useBottomSpace } from '@/components/BottomSpace';
import { IconButton } from '@/components/Button';
import { SearchField } from '@/components/Field';
import { useFloatingRoom } from '@/components/FloatingSpace';
import { floatingIcons, headerIcons } from '@/components/Header';
import { Icon } from '@/components/Icon';
import { SkeletonRows } from '@/components/Loading';
import { PressScale } from '@/components/PressScale';
import { PagedList, TabHeader } from '@/components/Screen';
import { optionsMenu } from '@/components/Select';
import { EmptyState, QueryView } from '@/components/States';
import { Page } from '@/components/Surface';
import type { SwipeAction, SwipeItem } from '@/components/SwipeRow';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { usePerms } from '@/lib/auth';
import { confirm } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { useRefetchOnFocus } from '@/lib/lists';
import { goBack } from '@/lib/navigation';
import { useBackClose } from '@/lib/useBackClose';
import { colors, floatingShadow, space } from '@/theme';
import { refreshConversations, useConversations, useWhatsAppSummary } from './api';
import { ConversationRow } from './ConversationRow';
import { ArchivedRow, FilterPills, LargeTitle, RecentSearches, SmallTitle } from './ConversationsTop';
import { hasGroups } from './groups';
import { boxCount, BOXES, boxesOf, canSend, isUnread, type ListBox } from './labels';
import { NewConversationSheet } from './NewConversationSheet';
import { NewGroupSheet } from './NewGroupSheet';
import type { Conversation, Summary } from './types';
import { useConversationActions } from './useConversationActions';

const ANDROID = Platform.OS === 'android';
const TITLE = 'Conversas';
const ARCHIVED = 'Arquivadas';
/** Quanto a lista rola até o título grande passar por baixo da barra. */
const TITLE_GONE = 36;
const FAB = 56;
const ALL_NUMBERS = 'Todos os números';
const open = (id: string) => router.push(`/conversas/${id}` as Href);
const back = () => floatingIcons([{ icon: 'back', label: 'Voltar', onPress: goBack }]);

/** Aba Conversas: as do WhatsApp do escritório que a pessoa atende. */
export const ConversationsScreen = () => <Conversations />;

/** As arquivadas, numa tela por cima da aba. */
export const ArchivedScreen = () => <Conversations archived />;

function Conversations({ archived }: { archived?: boolean }) {
  const perms = usePerms();
  const summary = useWhatsAppSummary();
  const admin = perms.can('admin.access');
  return (
    <Page tab white>
      {archived && <Stack.Screen options={{ headerShown: false, title: ARCHIVED }} />}
      {summary.data?.connections.length ? (
        <Inbox summary={summary.data} archived={archived} />
      ) : (
        <>
          <TabHeader
            title={archived ? ARCHIVED : TITLE}
            brand={brandOf(archived, false)}
            leading={archived && back()}
          />
          {!ANDROID && !archived && <LargeTitle>{TITLE}</LargeTitle>}
          {perms.feature('whatsapp') ? (
            <QueryView query={summary} loading={<SkeletonRows avatar />}>
              {() => (
                <EmptyState
                  title={admin ? 'Conecte o WhatsApp do escritório' : 'Nenhum número liberado para você'}
                  description={
                    admin
                      ? 'A conexão é feita no Orvya pelo computador, em Configurações › Integrações. Depois, as conversas aparecem aqui.'
                      : 'Peça a um administrador para incluir você em um número de WhatsApp.'
                  }
                />
              )}
            </QueryView>
          ) : (
            <EmptyState
              title="O WhatsApp não está disponível"
              description="Este recurso não faz parte do plano do escritório."
            />
          )}
        </>
      )}
    </Page>
  );
}

/**
 * O título da barra no iPhone, sempre no meio: o das arquivadas fica à vista, e o da aba espera o título grande sair. No
 * Android, ele é o das outras abas, ao lado do botão do menu.
 */
const brandOf = (archived: boolean | undefined, scrolled: boolean) =>
  ANDROID ? null : archived ? (
    <Text variant="heading" accessibilityRole="header">
      {ARCHIVED}
    </Text>
  ) : (
    <SmallTitle shown={scrolled}>{TITLE}</SmallTitle>
  );

/** Quantas conversas abertas pela pesquisa ficam à mão. */
const RECENTS = 10;
const RECENTS_KEY = ['whatsapp-pesquisas'];

/**
 * Quem foi procurado há pouco. Fica só na memória, com o que veio da API: nome de cliente não é gravado no aparelho, e sair da
 * conta apaga a lista.
 */
function useRecentSearches() {
  const client = useQueryClient();
  const { data = [] } = useQuery({
    queryKey: RECENTS_KEY,
    queryFn: () => client.getQueryData<Conversation[]>(RECENTS_KEY) ?? [],
    staleTime: Infinity,
    gcTime: Infinity,
  });
  return {
    items: data,
    add: (conversation: Conversation) =>
      client.setQueryData<Conversation[]>(RECENTS_KEY, (now = []) =>
        [conversation, ...now.filter(({ id }) => id !== conversation.id)].slice(0, RECENTS),
      ),
    clear: () => client.setQueryData<Conversation[]>(RECENTS_KEY, []),
  };
}

function Inbox({ summary, archived }: { summary: Summary; archived?: boolean }) {
  const client = useQueryClient();
  const perms = usePerms();
  const bottom = useBottomSpace();
  /** O botão do Orvya IA fica embaixo, no mesmo canto. */
  const room = useFloatingRoom();
  const actions = useConversationActions(summary);
  const rows = useRef<FlatList<Conversation>>(null);
  useScrollToTop(rows);
  const [scrolled, setScrolled] = useState(false);
  const [box, setBox] = useState<ListBox>(archived ? 'CLOSED' : 'ALL');
  /** Lista (etiqueta) escolhida; vale no lugar da caixa. */
  const [tagId, setTagId] = useState<string>();
  const [q, setQ] = useState('');
  const toast = useToast();
  const recents = useRecentSearches();
  /** Pesquisando: o título sai, e o X ao lado do campo encerra. */
  const [searching, setSearching] = useState(false);
  /** Muda a cada pesquisa encerrada, para o campo recomeçar vazio e sem o teclado. */
  const [round, setRound] = useState(0);
  const endSearch = () => {
    setSearching(false);
    setQ('');
    setRound(round + 1);
  };
  useBackClose(searching, endSearch);
  const visit = (conversation: Conversation) => {
    if (searching) recents.add(conversation);
    open(conversation.id);
  };
  const clearRecents = async () => {
    const confirmed = await confirm({
      title: 'Limpar pesquisas recentes?',
      message: 'Essa ação não poderá ser desfeita.',
      confirmLabel: 'Limpar',
      destructive: true,
    });
    if (!confirmed) return;
    recents.clear();
    toast.success('Pesquisas recentes apagadas.');
  };
  const [number, setConnectionId] = useState<string | null>(null);
  // O número escolhido pode ter sido excluído: a lista volta a mostrar todos.
  const connectionId = summary.connections.some(({ id }) => id === number) ? number : null;
  const [starting, setStarting] = useState(false);
  const [grouping, setGrouping] = useState(false);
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
  const canGroup = summary.connections.some((connection) => canSend(connection) && hasGroups(connection));
  const canCreate =
    !archived && !perms.readOnly && perms.can('records.create') && summary.connections.some(canSend);
  // Uma API anterior não manda as listas.
  const lists = summary.lists ?? [];
  const filters = archived
    ? []
    : [
        ...boxesOf(summary)
          .filter(({ value }) => value !== 'CLOSED')
          .map(({ value, label }) => ({ value: value as string, label, count: boxCount(summary, value) })),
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
    const pinned = selected.every((conversation) => conversation.pinned);
    const muted = selected.every((conversation) => conversation.muted);
    return headerIcons([
      {
        icon: 'pin',
        label: pinned ? 'Desafixar' : 'Fixar',
        hidden: archived,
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
      icon: isUnread(conversation) ? 'read-full' : 'unread-full',
      color: colors.primary,
      onPress: () => actions.toggleRead(conversation),
    },
    ...(conversation.status === 'CLOSED'
      ? []
      : [
          {
            label: conversation.pinned ? 'Desafixar' : 'Fixar',
            icon: 'pin-full' as const,
            color: colors.gray,
            onPress: () => actions.togglePin(conversation),
          },
        ]),
  ];
  const trailingOf = (conversation: Conversation): SwipeItem[] => [
    {
      label: 'Mais',
      icon: 'ellipsis-h',
      color: colors.gray,
      menu: { actions: actions.menuOf(conversation) },
    },
    ...(actions.canEdit
      ? [
          {
            label: conversation.status === 'CLOSED' ? 'Desarquivar' : 'Arquivar',
            icon: 'archive-full' as const,
            color: colors.primary,
            onPress: () => void actions.archive(conversation),
          },
        ]
      : []),
  ];

  return (
    <View style={styles.fill}>
      <TabHeader
        title={selecting ? String(selected.length) : archived ? ARCHIVED : TITLE}
        brand={brandOf(archived, scrolled)}
        leading={
          selecting
            ? floatingIcons([{ icon: 'times', label: 'Cancelar seleção', onPress: stop }])
            : archived && back()
        }
        // No Android, o botão fica embaixo, ao alcance do dedo.
        tint={ANDROID ? undefined : colors.primary}
        actions={
          selecting
            ? selectionBar()
            : canCreate &&
              !ANDROID && (
                <IconButton icon="plus" inverse label="Nova conversa" onPress={() => setStarting(true)} />
              )
        }
      />
      <PagedList
        ref={rows}
        testID="conversas-whatsapp"
        list={list}
        extraData={[marked, summary]}
        onRefresh={() => refreshConversations(client)}
        onScroll={({ nativeEvent }) => setScrolled(nativeEvent.contentOffset.y > TITLE_GONE)}
        scrollEventThrottle={32}
        skeleton={<SkeletonRows avatar />}
        contentStyle={canCreate && ANDROID && { paddingBottom: bottom + room + FAB + space.xxl * 2 }}
        header={
          <View>
            {!ANDROID && !archived && !searching && <LargeTitle>{TITLE}</LargeTitle>}
            <View style={styles.search}>
              <SearchField
                key={round}
                value={q}
                onSearch={setQ}
                onFocus={() => setSearching(true)}
                label="Pesquisar nome ou telefone"
                style={styles.fill}
              />
              {searching && <IconButton icon="times" label="Encerrar a pesquisa" onPress={endSearch} />}
            </View>
            {searching && !q && (
              <RecentSearches items={recents.items} onOpen={visit} onClear={() => void clearRecents()} />
            )}
            {(many || filters.length > 0) && (
              <FilterPills
                items={filters}
                value={tagId ? `lista:${tagId}` : box}
                onChange={choose}
                number={
                  many
                    ? {
                        label: summary.connections.find(({ id }) => id === connectionId)?.name ?? ALL_NUMBERS,
                        chosen: !!connectionId,
                        menu: optionsMenu({
                          options: summary.connections.map(({ id, name }) => ({ value: id, label: name })),
                          value: connectionId,
                          onSelect: setConnectionId,
                          clearLabel: ALL_NUMBERS,
                        }),
                      }
                    : undefined
                }
              />
            )}
            {box === 'ALL' && !tagId && !q && !searching && <ArchivedRow />}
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
            onPress={() => (selecting ? toggle(conversation.id) : visit(conversation))}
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
      {canCreate && ANDROID && !selecting && (
        <View style={[styles.fab, { bottom: bottom + space.md + room }]}>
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
        onGroup={canGroup ? () => setGrouping(true) : undefined}
      />
      {canGroup && (
        <NewGroupSheet
          open={grouping}
          connections={summary.connections}
          onClose={() => setGrouping(false)}
          onOpen={open}
        />
      )}
      {actions.sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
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
