import { useMutation, useQueryClient } from '@tanstack/react-query';
import { masks } from '@orvya/ui/masks';
import { router, Stack, type Href } from 'expo-router';
import { use, useEffect, useEffectEvent, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type SectionList,
  type SectionListData,
} from 'react-native';
import Animated, {
  interpolate,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IconButton } from '@/components/Button';
import { SearchField } from '@/components/Field';
import { floatingIcons } from '@/components/Header';
import { Glyph, type IconName } from '@/components/Icon';
import { SkeletonRows } from '@/components/Loading';
import { LastRow, MenuGroup, MenuRow, Row } from '@/components/Row';
import { GroupedList, type ListSection } from '@/components/Screen';
import { optionsMenu } from '@/components/Select';
import { EmptyState } from '@/components/States';
import { Block, Page, RowLine, useBackdrop } from '@/components/Surface';
import { Text } from '@/components/Text';
import { useToast } from '@/components/Toast';
import { joined, phoneType, spoken } from '@/features/contatos/labels';
import { useContactBook } from '@/features/contatos/queries';
import type { ContactListItem } from '@/features/contatos/types';
import { whatsAppNumber } from '@/features/mensagens/whatsapp';
import { usePerms } from '@/lib/auth';
import { ApiError } from '@/lib/errors';
import { haptics } from '@/lib/haptics';
import { goBack } from '@/lib/navigation';
import { useBackClose } from '@/lib/useBackClose';
import { colors, column, radius, size, space } from '@/theme';
import { keys, startConversation, useConversations, useWhatsAppSummary } from './api';
import { ContactAvatar, PersonAvatar } from './ContactAvatar';
import { hasGroups } from './groups';
import { canSend } from './labels';
import { LetterIndex } from './LetterIndex';
import { NewGroupSheet } from './NewGroupSheet';
import type { ConnectionLite, Conversation } from './types';

const ANDROID = Platform.OS === 'android';
const TITLE = 'Nova conversa';
const SEARCH = 'Nome ou telefone';
const AVATAR = 40;
/** Alturas fixas: com elas, a letra tocada no índice é alcançada sem desenhar tudo o que vem antes. */
const ROW = 56;
const HEADING = 44;
/** Quantas pessoas aparecem em "Contatos frequentes". */
const FREQUENT = 4;
/** Contatos sem celular ficam de fora: com menos linhas que isto, a tela não enche, e a página seguinte vem sozinha. */
const SCREENFUL = 15;
/** Até quantas páginas vêm sozinhas. Depois, a pessoa pesquisa ou escolhe uma letra. */
const AUTO_PAGES = 5;
/** A pesquisa sobe para o lugar do título. */
const RISE_MS = 250;
const PHONE = /^[\d\s()+.-]+$/;

/** Uma linha: a conversa que já existe, o telefone de um contato ou o número digitado. */
type Choice = { id: string; name: string; detail?: string } & (
  | { conversation: Conversation; phone?: undefined }
  | { conversation?: undefined; phone: string; contactId?: string }
);

/** "+55 11 98765-4321", como o WhatsApp mostra um número que não está salvo. */
function phoneLabel(number: string) {
  if (!/^55\d{10,11}$/.test(number)) return `+${number}`;
  const local = number.slice(4);
  return `+55 ${number.slice(2, 4)} ${local.slice(0, -4)}-${local.slice(-4)}`;
}

/** A letra do nome, sem o acento; o que não começa por letra fica junto, no "#". */
function letterOf(name: string) {
  const letter = name.trim().charAt(0).normalize('NFD').charAt(0).toUpperCase();
  return /[A-Z]/.test(letter) ? letter : '#';
}

/** Os celulares de um contato, um por linha. O número só aparece quando há mais de um para escolher. */
function choicesOf({ id, name, phones }: ContactListItem): Choice[] {
  const mobiles = phones.filter(({ type, number }) => type !== 'FAX' && whatsAppNumber(number));
  return mobiles.map((phone) => ({
    id: `${id}:${phone.number}`,
    name,
    detail: mobiles.length > 1 ? joined(phone.number, phoneType(phone)) : undefined,
    phone: phone.number,
    contactId: id,
  }));
}

/** No iPhone, um cartão por letra, como na agenda dele; no Android, uma lista só. */
function contactSections(rows: Choice[], searching: boolean): ListSection<Choice>[] {
  if (!rows.length) return [];
  if (ANDROID || searching) return [{ key: 'contatos', title: 'Contatos', data: rows }];
  const sections: ListSection<Choice>[] = [];
  for (const row of rows) {
    const title = letterOf(row.name);
    const current = sections.at(-1);
    if (current?.title === title) current.data.push(row);
    else sections.push({ key: `${title}:${row.id}`, title, data: [row] });
  }
  return sections;
}

/**
 * O escritório escreve primeiro. É a "Nova conversa" do WhatsApp Business: no iPhone, uma folha que sobe, com o X no alto, a
 * pesquisa à vista e as letras na margem; no Android, uma tela inteira com o voltar e a lupa. O toque num contato já abre a
 * conversa, e um número que não está salvo é só digitar na pesquisa.
 */
export function NewConversationScreen() {
  const perms = usePerms();
  const summary = useWhatsAppSummary();
  const usable = summary.data?.connections.filter(canSend) ?? [];
  if (perms.readOnly || !perms.can('records.create') || (summary.data && !usable.length))
    return (
      <Frame>
        <EmptyState
          title="Não é possível começar uma conversa"
          description={
            summary.data && !usable.length
              ? 'Nenhum número do escritório está pronto para enviar mensagens.'
              : 'Seu acesso não permite escrever pelo WhatsApp do escritório.'
          }
        />
      </Frame>
    );
  return <People usable={usable} />;
}

function People({ usable }: { usable: ConnectionLite[] }) {
  const client = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  /** A pesquisa está no lugar do título. */
  const [searching, setSearching] = useState(false);
  const endSearch = () => {
    setSearching(false);
    setQ('');
  };
  useBackClose(searching, endSearch);
  const [chosen, setChosen] = useState<string | null>(null);
  const number = usable.find(({ id }) => id === chosen) ?? usable[0];
  /** O telefone que o servidor não aceitou, com o motivo escrito na própria linha. */
  const [refused, setRefused] = useState<{ id: string; text: string } | null>(null);
  const [grouping, setGrouping] = useState(false);
  /** O grupo criado só abre depois que a folha dele desce: o iPhone não troca de tela com uma folha por cima. */
  const created = useRef<string>(undefined);

  const conversations = useConversations({ box: 'ANY' });
  const contacts = useContactBook(q);
  const { query, loadMore } = contacts;
  const digits = PHONE.test(q) ? q.replace(/\D/g, '') : '';
  // Algarismos também acham um CPF: numa pesquisa de telefone, ele não interessa.
  const people = contacts.items
    .flatMap(choicesOf)
    .filter(
      ({ name, phone }) =>
        !digits || name.includes(q) || whatsAppNumber(phone!)!.includes(digits.replace(/^0+/, '')),
    );
  const typed = digits ? whatsAppNumber(q) : null;
  // Enquanto a resposta não chega, não dá para dizer que o número não é de ninguém.
  const checking = !!typed && query.isPlaceholderData;
  const unsaved =
    typed && !checking && !people.some(({ phone }) => whatsAppNumber(phone!) === typed) ? typed : null;
  const frequent = q
    ? []
    : conversations.items
        .filter(
          ({ blocked, isGroup, connectionId }) =>
            !blocked && !isGroup && usable.some(({ id }) => id === connectionId),
        )
        .slice(0, FREQUENT)
        .map((conversation): Choice => ({
          id: `frequente:${conversation.id}`,
          name: conversation.name,
          conversation,
        }));
  const sections = checking
    ? []
    : [
        { key: 'frequentes', title: 'Contatos frequentes', data: frequent },
        ...contactSections(people, !!q),
        {
          key: 'digitado',
          title: 'Não estão na sua lista de contatos',
          data: unsaved ? [{ id: `digitado:${unsaved}`, name: phoneLabel(unsaved), phone: unsaved }] : [],
        },
      ].filter(({ data }) => data.length > 0);

  const pages = query.data?.pages.length ?? 0;
  const short = !query.isPlaceholderData && people.length < SCREENFUL && pages < AUTO_PAGES;
  useEffect(() => {
    if (pages && short) loadMore();
  }, [pages, short, loadMore]);

  const list = useRef<ComponentRef<typeof SectionList>>(null);
  const [top, setTop] = useState(0);
  /** A letra tocada que ainda não chegou do servidor. */
  const wanted = useRef<string>(undefined);
  /** Vai à letra ou, sem ninguém nela, à seguinte. */
  const jump = (letter: string) => {
    let at = sections.findIndex(({ title }) => title === letter);
    if (at < 0 && letter !== '#')
      at = sections.findIndex(({ title }) => title.length === 1 && title > letter);
    wanted.current = at < 0 && query.hasNextPage && !query.isFetchNextPageError ? letter : undefined;
    if (wanted.current) loadMore();
    if (at < 0) at = letter === '#' ? -1 : sections.length - 1;
    if (at >= 0) list.current?.scrollToLocation({ sectionIndex: at, itemIndex: 0, animated: false });
  };
  const arrived = useEffectEvent(() => {
    if (wanted.current) jump(wanted.current);
  });
  useEffect(() => arrived(), [contacts.items]);

  const open = (id: string) => router.replace(`/conversas/${id}?escrever=1` as Href);
  const start = useMutation({
    mutationFn: ({ phone, contactId }: { id: string; phone: string; contactId?: string }) =>
      startConversation({ connectionId: number.id, phone, contactId }),
    onSuccess: (conversation) => {
      client.setQueryData(keys.detail(conversation.id), conversation);
      void client.invalidateQueries({ queryKey: keys.lists });
    },
  });
  const choose = (choice: Choice) => {
    if (start.isPending) return;
    if (choice.conversation) return open(choice.conversation.id);
    if (!number) return;
    setRefused(null);
    Keyboard.dismiss();
    const { id, phone, contactId } = choice;
    // Aqui, e não na mutação: quem fechou a tela antes da resposta não é levado à conversa.
    start.mutate(
      { id, phone, contactId },
      {
        onSuccess: (conversation) => open(conversation.id),
        onError: (error) => {
          const text = error instanceof ApiError ? error.fieldErrors.phone : undefined;
          if (!text) return void toast.error(error);
          haptics.error();
          setRefused({ id, text });
        },
      },
    );
  };

  const canGroup = usable.some(hasGroups);
  const newContact = () => {
    if (start.isPending) return;
    // O que foi digitado já entra no cadastro. O de outro país não cabe no campo de telefone dele.
    const params = digits ? typed?.startsWith('55') && { telefone: masks.phone(typed) } : q && { nome: q };
    router.push({ pathname: '/contatos/novo', params: { de: 'conversa', ...params } } as unknown as Href);
  };
  const shortcuts = !q && (
    <Shortcuts onHeight={setTop}>
      {usable.length > 1 && (
        <Shortcut
          icon="chats"
          label="Pelo número"
          value={number.name}
          menu={optionsMenu({
            options: usable.map(({ id, name, displayPhone }) => ({
              value: id,
              label: name,
              description: displayPhone ?? undefined,
            })),
            value: number.id,
            onSelect: setChosen,
          })}
        />
      )}
      {canGroup && (
        <Shortcut icon="users" label="Novo grupo" onPress={() => !start.isPending && setGrouping(true)} />
      )}
      <Shortcut icon="user-plus" label="Novo contato" last onPress={newContact} />
    </Shortcuts>
  );

  return (
    <Frame
      total={contacts.first?.totalAll}
      search={{
        value: q,
        onSearch: setQ,
        active: searching,
        onStart: () => setSearching(true),
        onRest: () => setSearching(false),
        onEnd: endSearch,
      }}
    >
      <GroupedList
        ref={list}
        testID="nova-conversa"
        // Puxar para baixo fecha a folha, e o teclado continua aberto ao rolar, como no WhatsApp do iPhone.
        refreshControl={undefined}
        keyboardDismissMode={ANDROID ? 'on-drag' : 'none'}
        automaticallyAdjustKeyboardInsets
        stickySectionHeadersEnabled={false}
        getItemLayout={(data, index) => layoutOf(data, index, shortcuts ? top : 0)}
        sections={sections}
        header={shortcuts || undefined}
        renderHeader={({ title }) => <Heading>{title}</Heading>}
        loading={query.isPending || checking}
        error={query.data ? undefined : query.error}
        onRefresh={() => query.refetch()}
        more={contacts}
        skeleton={checking ? <Looking /> : <SkeletonRows avatar />}
        footer={
          q ? (
            <View>
              <Heading>Mais</Heading>
              <Shortcuts>
                <Shortcut icon="user-plus" label="Novo contato" last onPress={newContact} />
              </Shortcuts>
            </View>
          ) : undefined
        }
        renderItem={(choice, section) => (
          <ChoiceRow
            choice={choice}
            refused={refused?.id === choice.id ? refused.text : undefined}
            kind={section.key === 'digitado' ? 'typed' : choice.conversation ? 'frequent' : 'contact'}
            onPress={() => choose(choice)}
          />
        )}
        empty={
          <EmptyState
            compact
            title={q ? 'Nenhum resultado' : 'Nenhum contato com celular'}
            description={
              digits
                ? 'Continue digitando o número, com o DDD.'
                : 'Para conversar com quem não está nos contatos, digite o número com DDD na pesquisa.'
            }
          />
        }
      />
      {!ANDROID && !q && people.length > 0 && <LetterIndex onLetter={jump} />}
      {start.isPending && <Opening />}
      {canGroup && (
        <NewGroupSheet
          open={grouping}
          connections={usable}
          onClose={() => setGrouping(false)}
          onOpen={(id) => {
            created.current = id;
          }}
          onClosed={() => created.current && open(created.current)}
        />
      )}
    </Frame>
  );
}

/** Onde fica cada linha: cada grupo tem o título, os itens e um fim sem altura. `top` são os atalhos de cima. */
function layoutOf(
  sections: SectionListData<Choice, ListSection<Choice>>[] | null,
  index: number,
  top: number,
) {
  let offset = top;
  let left = index;
  for (const { data } of sections ?? []) {
    if (left < data.length + 2) {
      if (left === 0) return { index, offset, length: HEADING };
      const item = left <= data.length;
      return { index, offset: offset + HEADING + (left - 1) * ROW, length: item ? ROW : 0 };
    }
    left -= data.length + 2;
    offset += HEADING + data.length * ROW;
  }
  return { index, offset, length: 0 };
}

interface Search {
  value: string;
  onSearch: (term: string) => void;
  /** O campo está no lugar do título. */
  active: boolean;
  onStart: () => void;
  /** O teclado desceu. O que foi digitado fica. */
  onRest: () => void;
  onEnd: () => void;
}

/** O alto da tela, que é do app nos dois: no iPhone, a pesquisa sobe para o lugar do título; no Android, a lupa a abre. */
function Frame({ search, total, children }: { search?: Search; total?: number; children: ReactNode }) {
  return (
    <Page>
      <Stack.Screen options={{ headerShown: false, title: TITLE }} />
      {ANDROID ? <AndroidBar search={search} total={total} /> : <SheetBar search={search} />}
      <View style={styles.fill}>{children}</View>
    </Page>
  );
}

const SEARCH_AT = space.md + size.touch + space.sm;

/** No iPhone, o título no centro, o X à direita e a pesquisa embaixo. Ao tocar nela, o título some e ela sobe para perto do X. */
function SheetBar({ search }: { search?: Search }) {
  const active = !!search && (search.active || !!search.value);
  const up = useSharedValue(0);
  useEffect(() => {
    up.set(withTiming(active ? 1 : 0, { duration: RISE_MS, reduceMotion: ReduceMotion.System }));
  }, [active, up]);
  const height = search ? SEARCH_AT + size.touch + space.sm : SEARCH_AT;
  const bar = useAnimatedStyle(() => ({ height: interpolate(up.get(), [0, 1], [height, SEARCH_AT]) }));
  const title = useAnimatedStyle(() => ({ opacity: 1 - up.get() }));
  const field = useAnimatedStyle(() => ({
    top: interpolate(up.get(), [0, 1], [SEARCH_AT, space.md]),
    right: interpolate(up.get(), [0, 1], [space.lg, space.lg + size.touch + space.sm]),
  }));
  return (
    <Animated.View style={[styles.sheetBar, bar]}>
      <Animated.View
        style={[styles.sheetTitle, title]}
        accessibilityElementsHidden={active}
        importantForAccessibility={active ? 'no-hide-descendants' : 'auto'}
      >
        <Text variant="heading" accessibilityRole="header" numberOfLines={1}>
          {TITLE}
        </Text>
      </Animated.View>
      <View style={styles.close}>{floatingIcons([{ icon: 'times', label: 'Fechar', onPress: goBack }])}</View>
      {search && (
        <Animated.View style={[styles.sheetSearch, field]}>
          <SearchField
            value={search.value}
            onSearch={search.onSearch}
            label={SEARCH}
            placeholder={SEARCH}
            onFocus={search.onStart}
            onBlur={search.onRest}
            style={styles.sheetField}
          />
        </Animated.View>
      )}
    </Animated.View>
  );
}

/**
 * No Android, o voltar, o título com o total de contatos e a lupa. Ela põe a pesquisa no lugar deles, com a tecla que troca as
 * letras pelos números.
 */
function AndroidBar({ search, total }: { search?: Search; total?: number }) {
  const insets = useSafeAreaInsets();
  const [digits, setDigits] = useState(false);
  const active = !!search?.active;
  return (
    <View style={[styles.bar, { paddingTop: insets.top + space.xs, backgroundColor: useBackdrop() }]}>
      {floatingIcons([
        active
          ? { icon: 'back', label: 'Encerrar a pesquisa', onPress: search!.onEnd }
          : { icon: 'back', label: 'Voltar', onPress: goBack },
      ])}
      {active ? (
        <>
          <SearchField
            autoFocus
            value={search!.value}
            onSearch={search!.onSearch}
            label={SEARCH}
            placeholder={SEARCH}
            keyboardType={digits ? 'phone-pad' : 'default'}
            style={styles.fill}
          />
          <IconButton
            icon={digits ? 'keyboard' : 'dialpad'}
            label={digits ? 'Usar o teclado de letras' : 'Usar o teclado de números'}
            onPress={() => setDigits(!digits)}
          />
        </>
      ) : (
        <>
          <View style={styles.fill}>
            <Text variant="heading" accessibilityRole="header" numberOfLines={1}>
              {TITLE}
            </Text>
            {total !== undefined && (
              <Text variant="small" tone="muted" numberOfLines={1}>
                {total === 1 ? '1 contato' : `${total.toLocaleString('pt-BR')} contatos`}
              </Text>
            )}
          </View>
          {search &&
            floatingIcons([
              {
                icon: 'search',
                label: 'Pesquisar contatos',
                onPress: () => {
                  setDigits(false);
                  search.onStart();
                },
              },
            ])}
        </>
      )}
    </View>
  );
}

/** O título de um grupo: cinza, alinhado com o texto do cartão. */
const Heading = ({ children }: { children: string }) => (
  <View style={styles.heading}>
    <Text
      variant="strong"
      tone="muted"
      accessibilityRole="header"
      numberOfLines={1}
      maxFontSizeMultiplier={1.2}
    >
      {children}
    </Text>
  </View>
);

/** No lugar do resultado, enquanto se confere se o número digitado é de um contato. */
const Looking = () => (
  <View style={styles.shortcuts}>
    <Block style={styles.looking}>
      <ActivityIndicator color={colors.muted} />
      <Text variant="small" tone="muted">
        Procurando nos contatos…
      </Text>
    </Block>
  </View>
);

/** Entre o toque e a conversa, que o servidor ainda está abrindo. */
const Opening = () => (
  <View
    style={[StyleSheet.absoluteFill, styles.opening]}
    accessibilityViewIsModal
    accessibilityLiveRegion="polite"
  >
    <Block style={styles.openingBox}>
      <Text variant="heading">Carregando</Text>
      <ActivityIndicator color={colors.muted} />
    </Block>
  </View>
);

/** Os atalhos: um cartão no iPhone, linhas soltas no Android. */
const Shortcuts = ({ onHeight, children }: { onHeight?: (height: number) => void; children: ReactNode }) => (
  <View
    onLayout={onHeight && (({ nativeEvent }) => onHeight(nativeEvent.layout.height))}
    style={!ANDROID && styles.shortcuts}
  >
    {ANDROID ? children : <MenuGroup>{children}</MenuGroup>}
  </View>
);

function Shortcut({
  icon,
  label,
  value,
  last,
  menu,
  onPress,
}: { icon: IconName } & Pick<
  Parameters<typeof MenuRow>[0],
  'label' | 'value' | 'last' | 'menu' | 'onPress'
>) {
  // O número escolhido abre uma lista, que a linha de menu já sabe mostrar nos dois.
  if (!ANDROID || menu)
    return (
      <MenuRow
        icon={icon}
        label={label}
        value={value}
        last={last}
        menu={menu}
        hideArrow={!menu}
        onPress={onPress}
      />
    );
  return (
    <LastRow value>
      <Row
        accessibilityLabel={label}
        onPress={onPress}
        style={styles.shortcut}
        leading={
          <View style={styles.circle}>
            <Glyph name={icon} size={22} color={colors.inverse} />
          </View>
        }
      >
        <Text variant="heading">{label}</Text>
      </Row>
    </LastRow>
  );
}

function ChoiceRow({
  choice,
  kind,
  refused,
  onPress,
}: {
  choice: Choice;
  /** `typed`: o número digitado, em que a linha diz o que o toque faz. */
  kind: 'frequent' | 'contact' | 'typed';
  refused?: string;
  onPress: () => void;
}) {
  const last = use(LastRow);
  const backgroundColor = useBackdrop();
  const { name, detail, conversation } = choice;
  const typed = kind === 'typed';
  const below = refused ?? detail;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[typed ? `Conversar com ${name}` : name, below && spoken(below)]
        .filter(Boolean)
        .join(', ')}
      onPress={onPress}
      style={({ pressed }) => [
        styles.person,
        { backgroundColor: pressed ? colors.pressed : backgroundColor },
      ]}
    >
      {conversation ? (
        <ContactAvatar conversation={conversation} size={AVATAR} />
      ) : (
        <PersonAvatar id={choice.contactId ?? choice.id} name={typed ? null : name} size={AVATAR} />
      )}
      <View style={styles.fill}>
        <Text
          variant={kind === 'contact' ? 'heading' : 'input'}
          numberOfLines={1}
          maxFontSizeMultiplier={1.2}
        >
          {name}
        </Text>
        {!!below && (
          <Text
            variant="small"
            tone={refused ? 'danger' : 'muted'}
            numberOfLines={1}
            maxFontSizeMultiplier={1.2}
          >
            {below}
          </Text>
        )}
      </View>
      {typed && (
        <Text variant="heading" tone="primary" maxFontSizeMultiplier={1.2}>
          Conversar
        </Text>
      )}
      {!last && <RowLine inset={space.lg + AVATAR + space.md} end={space.lg} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, minWidth: 0 },
  sheetBar: { ...column, zIndex: 1 },
  sheetTitle: {
    position: 'absolute',
    top: space.md,
    left: space.lg + size.touch,
    right: space.lg + size.touch,
    height: size.touch,
    alignItems: 'center',
    justifyContent: 'center',
  },
  close: { position: 'absolute', top: space.md, right: space.lg },
  sheetSearch: { position: 'absolute', left: space.lg },
  sheetField: { height: size.touch, borderRadius: size.touch / 2 },
  shortcuts: { paddingHorizontal: space.lg, paddingTop: space.xs },
  heading: {
    height: HEADING,
    justifyContent: 'flex-end',
    paddingHorizontal: space.lg * 2,
    paddingBottom: space.sm,
  },
  looking: { alignItems: 'center', gap: space.md, paddingVertical: space.xl },
  opening: {
    zIndex: 2,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.xxl,
    backgroundColor: colors.overlay,
  },
  openingBox: { width: '100%', maxWidth: 320, gap: space.xl, padding: space.xl, borderRadius: radius.card },
  bar: {
    ...column,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: size.touch + space.md,
    paddingHorizontal: space.lg,
    paddingBottom: space.xs,
  },
  shortcut: { alignItems: 'center' },
  person: {
    height: ROW,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
  },
  circle: {
    width: AVATAR,
    height: AVATAR,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AVATAR / 2,
    backgroundColor: colors.primary,
  },
});
