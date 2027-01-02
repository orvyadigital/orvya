import { useInfiniteQuery, useQuery, type InfiniteData, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import type { TagRef } from '@/modules/tags/api';

/** WhatsApp no CRM: tipos e consultas de `backend/app/Modules/WhatsApp` e das respostas rápidas (`Modules/Messages`). */

/** `QR`: aparelho conectado por QR Code, sem a API oficial da Meta. */
export type ConnectionMode = 'COEXISTENCE' | 'CLOUD' | 'QR';
export type ConnectionStatus = 'ACTIVE' | 'RECONNECT_REQUIRED' | 'DISCONNECTED';
export type AiMode = 'OFF' | 'SUGGEST' | 'AUTO';

export interface Connection {
  id: string;
  name: string;
  mode: ConnectionMode;
  displayPhone: string | null;
  verifiedName: string | null;
  qualityRating: string | null;
  status: ConnectionStatus;
  statusReason: string | null;
  suspended: boolean;
  needsPin: boolean;
  paymentIssue: boolean;
  paymentUrl: string | null;
  accessMode: 'ALL' | 'SELECTED';
  userIds: string[];
  teamIds: string[];
  aiMode: AiMode;
  aiAssistantId: string | null;
  aiAssistantName: string | null;
  contactsSync: string | null;
  historySync: string | null;
  historyProgress: number | null;
  /** Só no modo QR. Ausentes numa API anterior. */
  groupsEnabled?: boolean;
  restriction?: 'NEW_CHATS' | 'QUOTA' | 'TEMPORARY_BAN' | 'BANNED' | null;
  restrictedUntil?: string | null;
  lastEventAt: string | null;
  connectedAt: string | null;
  disconnectedAt: string | null;
}

export interface ConnectionsOverview {
  limit: number;
  used: number;
  signup: { appId: string; configId: string; version: string } | null;
  /** Conexão por QR Code liberada para o escritório. Ausente numa API anterior. */
  qr?: boolean;
  items: Connection[];
}

/** Pareamento por QR Code em andamento. */
export interface QrPairing {
  id: string;
  state: 'STARTING' | 'SCAN' | 'CONNECTED' | 'FAILED';
  qr: string | null;
  message: string | null;
  canRetry: boolean;
  connection: Connection | null;
}

/** Número como a pessoa que atende o vê (`GET whatsapp/summary`). */
export interface ConnectionLite {
  id: string;
  name: string;
  displayPhone: string | null;
  mode: ConnectionMode;
  status: ConnectionStatus;
  suspended: boolean;
  aiMode: AiMode;
  needsPin: boolean;
  historySync: string | null;
  historyProgress: number | null;
  /** Número por QR Code com os grupos ligados. Ausente numa API anterior. */
  groups?: boolean;
}

export interface Summary {
  connections: ConnectionLite[];
  unread: number;
  mine: number;
  unassigned: number;
  /** Listas (etiquetas) com alguma conversa. */
  lists: TagRef[];
  transcription: boolean;
  ai: boolean;
  /** Algum número mostra os grupos. Ausente numa API anterior. */
  groups?: boolean;
  /** Conversas abertas em cada caixa. Ausente numa API anterior, como as pessoas e as equipes. */
  boxes?: Partial<Record<Box, number>>;
  people?: Staff[];
  teams?: Staff[];
}

/** Pessoa ou equipe que atende, com as conversas abertas dela. */
export interface Staff {
  id: string;
  name: string;
  open: number;
}

/** `ANY`: todas, para escolher o destino de um encaminhamento. `CLOSED`: a caixa antiga das fechadas. */
export type Box =
  | 'MINE'
  | 'MENTIONS'
  | 'CREATED'
  | 'UNASSIGNED'
  | 'UNREAD'
  | 'FAVORITES'
  | 'PRIORITY'
  | 'GROUPS'
  | 'ALL'
  | 'CLOSED'
  | 'ANY';
export type ListStatus = 'OPEN' | 'SNOOZED' | 'CLOSED';
export type ListSort = 'RECENT' | 'OLDEST' | 'WAITING' | 'STARTED' | 'PRIORITY';

/** O que a lista e o alto da conversa mostram de um grupo. */
export interface GroupSummary {
  size: number;
  /** O número do escritório saiu ou foi removido. */
  left: boolean;
  admin: boolean;
  canSend: boolean;
  /** Só na conversa aberta: "Ana, Bruno, Você". */
  members?: string;
}

export interface Conversation {
  id: string;
  connectionId: string;
  phone: string | null;
  profileName: string | null;
  name: string;
  contact: { id: string; name: string; isClient: boolean } | null;
  assignedTo: { id: string; name: string } | null;
  status: 'OPEN' | 'CLOSED';
  aiState: string;
  handoffReason: string | null;
  unread: number;
  lastMessageAt: string | null;
  lastPreview: string | null;
  lastDirection: 'IN' | 'OUT' | null;
  /** Ausente numa API anterior, que só manda a prévia pronta. */
  lastMessage?: (Quoted & { status: MessageStatus }) | null;
  windowEndsAt: string | null;
  blocked: boolean;
  /** Só no modo QR. Ausentes numa API anterior. */
  isGroup?: boolean;
  group?: GroupSummary;
  photoAt?: string | null;
  lists: TagRef[];
  /** Só da própria pessoa. */
  pinned: boolean;
  favorite: boolean;
  muted: boolean;
  markedUnread: boolean;
  /** Ausentes numa API anterior, daqui até o fim. */
  snoozedUntil?: string | null;
  priority?: boolean;
  startedAt?: string;
  lastNote?: { body: string; by: string | null; at: string } | null;
}

interface Person {
  id: string;
  name: string;
}

/** Registro da conversa, só para a equipe: a nota interna ou o que alguém fez nela. */
export interface ConversationEvent {
  id: string;
  type: 'NOTE' | 'ASSIGNED' | 'CLOSED' | 'REOPENED' | 'SNOOZED' | 'WOKE' | 'PRIORITY' | 'UNPRIORITY';
  /** Nulo: o próprio sistema. */
  by: Person | null;
  at: string;
  body: string | null;
  mentions: Person[];
  to: Person | null;
  until: string | null;
  /** `UNSENT`: uma mensagem do escritório falhou ou ficou sem confirmação. */
  reason: 'TIME' | 'MESSAGE' | 'UNSENT' | null;
  canDelete: boolean;
}

export interface ConversationDetail extends Conversation {
  matter: { id: string | null; title: string } | null;
  secrecy: boolean;
  suggestions: { id: string; name: string }[];
}

export type MessageStatus =
  'SENDING' | 'SENT' | 'DELIVERED' | 'READ' | 'PLAYED' | 'FAILED' | 'UNCONFIRMED' | 'RECEIVED';

/** Mensagem citada numa resposta. */
export interface Quoted {
  id: string;
  direction: 'IN' | 'OUT';
  /** Texto pronto, com o nome do tipo na mídia. */
  preview: string;
  /** Tipo da mensagem, ou `revoked` quando foi apagada. */
  type?: string;
  text?: string | null;
  mediaName?: string | null;
  mediaReady?: boolean;
  /** Em grupo, quem escreveu. */
  author?: string | null;
  authorId?: string | null;
}

export interface Message {
  id: string;
  clientId: string | null;
  /** `NONE`: aviso do grupo ("Ana saiu"). */
  direction: 'IN' | 'OUT' | 'NONE';
  origin: 'CUSTOMER' | 'OFFICE' | 'PHONE' | 'AI' | 'SYSTEM';
  type: string;
  body: string | null;
  payload: {
    latitude?: number;
    longitude?: number;
    contacts?: { name: string; phones: string[] }[];
    forwarded?: boolean;
  } | null;
  media: {
    status: 'PENDING' | 'READY' | 'FAILED' | 'EXPIRED';
    mime: string | null;
    name: string | null;
    size: number | null;
    /** Arquivo antigo do celular: só é baixado quando alguém pede. */
    onDemand?: boolean;
  } | null;
  /** Quem escreveu, nas mensagens de grupo. */
  author?: string | null;
  authorId?: string | null;
  /** Só de quem não está salvo. */
  authorPhone?: string | null;
  authorContactId?: string | null;
  /** Trechos do texto que marcam alguém ("@Ana"). */
  mentions?: string[];
  mentionsMe?: boolean;
  reactors?: { emoji: string; name: string; me: boolean }[];
  /** Texto do aviso do grupo. */
  notice?: string | null;
  transcript: string | null;
  transcriptStatus: 'PENDING' | 'DONE' | 'FAILED' | 'OFF' | null;
  replyTo: Quoted | null;
  reactions: Partial<Record<'in' | 'out', string>>;
  status: MessageStatus;
  error: string | null;
  sentBy: string | null;
  sentAt: string;
  edited: boolean;
  revoked: boolean;
}

export interface MessagesPage {
  items: Message[];
  hasMore: boolean;
}

export interface MetaTemplate {
  id: string;
  name: string;
  title: string;
  language: string;
  category: string;
  status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'PAUSED' | 'DISABLED';
  rejectedReason: string | null;
  header: string | null;
  body: string;
  footer: string | null;
  buttons: string[];
  variables: string[];
  sendable: boolean;
  /** Criado pelo Orvya para o "Lembrar pelo WhatsApp". Ausente numa API anterior. */
  reminder?: boolean;
}

export interface QuickReply {
  id: string;
  shortcut: string | null;
  name: string;
  body: string;
  attachment: { name: string; mime: string | null; type: string; size: number | null } | null;
  canEdit: boolean;
  updatedAt: string;
}

const KEY = ['whatsapp'] as const;
export const keys = {
  all: KEY,
  summary: [...KEY, 'summary'] as const,
  connections: [...KEY, 'connections'] as const,
  pairing: (id: string) => [...KEY, 'pairing', id] as const,
  lists: [...KEY, 'list'] as const,
  conversations: [...KEY, 'conversation'] as const,
  conversation: (id: string) => [...KEY, 'conversation', id] as const,
  detail: (id: string) => [...KEY, 'conversation', id, 'detail'] as const,
  messages: (id: string) => [...KEY, 'conversation', id, 'messages'] as const,
  events: (id: string) => [...KEY, 'conversation', id, 'events'] as const,
  group: (id: string) => [...KEY, 'conversation', id, 'group'] as const,
  people: (id: string) => [...KEY, 'people', id] as const,
  templates: (connectionId: string) => [...KEY, 'templates', connectionId] as const,
  quickReplies: ['messages', 'quick-replies'] as const,
};

/** Só com a função no plano e liberada: uma API anterior não manda `whatsapp`, e então o módulo não aparece. */
export function useWhatsAppEnabled(): boolean {
  return useMe().features?.whatsapp === true;
}

export function useWhatsAppSummary(enabled = true) {
  const on = useWhatsAppEnabled();
  return useQuery({
    queryKey: keys.summary,
    queryFn: ({ signal }) => api.get<Summary>('/whatsapp/summary', undefined, { signal }),
    enabled: on && enabled,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });
}

/** Números, limite do plano e dados da janela de conexão: só administradores. */
export function useConnections(enabled = true) {
  return useQuery({
    queryKey: keys.connections,
    queryFn: ({ signal }) => api.get<ConnectionsOverview>('/whatsapp/connections', undefined, { signal }),
    enabled,
    // A importação das conversas avança sozinha: a tela acompanha enquanto ela não termina.
    refetchInterval: (query) =>
      query.state.data?.items.some((c) => c.status === 'ACTIVE' && isImporting(c)) ? 10_000 : false,
  });
}

/** Importação das conversas do celular em andamento. */
export const isImporting = (c: Pick<Connection, 'historySync'>) =>
  c.historySync === 'REQUESTED' || c.historySync === 'RUNNING';

export interface ListFilters {
  box: Box;
  status?: ListStatus;
  sort?: ListSort;
  tagId?: string;
  assignedToId?: string;
  teamId?: string;
  contactId?: string;
  q?: string;
  connectionId?: string;
}

export function useConversations(filters: ListFilters, enabled = true) {
  return useInfiniteQuery({
    enabled,
    queryKey: [...keys.lists, filters],
    queryFn: ({ pageParam, signal }) =>
      api.get<{ items: Conversation[]; nextCursor: string | null }>(
        '/whatsapp/conversations',
        { ...filters, cursor: pageParam },
        { signal },
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useConversation(id: string | undefined) {
  return useQuery({
    queryKey: keys.detail(id ?? ''),
    queryFn: ({ signal }) =>
      api.get<ConversationDetail>(`/whatsapp/conversations/${id}`, undefined, { signal }),
    enabled: !!id,
  });
}

export function useEvents(id: string) {
  return useQuery({
    queryKey: keys.events(id),
    queryFn: async ({ signal }) =>
      (
        await api.get<{ items?: ConversationEvent[] }>(`/whatsapp/conversations/${id}/events`, undefined, {
          signal,
        })
      ).items ?? [],
  });
}

/** Quem atende o número da conversa: a quem ela pode ser atribuída e quem pode ser mencionado. */
export function usePeople(id: string, enabled = true) {
  return useQuery({
    queryKey: keys.people(id),
    queryFn: ({ signal }) => api.get<Person[]>(`/whatsapp/conversations/${id}/people`, undefined, { signal }),
    enabled: enabled && !!id,
    staleTime: 5 * 60_000,
  });
}

/** Da mais nova para trás: cada página traz as anteriores à primeira mensagem da página que já está na tela. */
export function useMessagesOf(id: string) {
  return useInfiniteQuery({
    queryKey: keys.messages(id),
    queryFn: ({ pageParam, signal }) =>
      api.get<MessagesPage>(
        `/whatsapp/conversations/${id}/messages`,
        { before: pageParam, notices: 1 },
        { signal },
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.hasMore ? last.items[0]?.id : undefined),
  });
}

/** Sem repetir o item que mudou de página entre duas buscas: fica o primeiro. */
export function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => !seen.has(item.id) && !!seen.add(item.id));
}

/** Mensagens na ordem de leitura. */
export const flatten = (data: InfiniteData<MessagesPage, unknown> | undefined): Message[] =>
  uniqueById([...(data?.pages ?? [])].reverse().flatMap((page) => page.items));

/** Começa a conversa com um telefone ou devolve a que já existe. */
export const startConversation = (body: { connectionId: string; phone: string; contactId?: string | null }) =>
  api.post<ConversationDetail>('/whatsapp/conversations', body);

/** Guarda a conversa que a API devolveu e atualiza as listas. */
export function putConversation(qc: QueryClient, conversation: ConversationDetail) {
  qc.setQueryData(keys.detail(conversation.id), conversation);
  void qc.invalidateQueries({ queryKey: keys.lists });
}

/** O processo da conversa num cadastro rápido. Sem o id (segredo de justiça), o título também não vai. */
export const matterOf = ({ matter }: ConversationDetail) => ({
  matterId: matter?.id ?? undefined,
  matterLabel: matter?.id ? matter.title : undefined,
});

/** Põe na tela a mensagem que o envio devolveu, sem esperar a próxima busca. */
export function putMessage(qc: QueryClient, conversationId: string, message: Message) {
  qc.setQueryData<InfiniteData<MessagesPage, string | undefined>>(keys.messages(conversationId), (data) => {
    if (!data?.pages.length) return data;
    const known = data.pages.some((page) => page.items.some((m) => m.id === message.id));
    return {
      ...data,
      pages: data.pages.map((page, n) =>
        known
          ? { ...page, items: page.items.map((m) => (m.id === message.id ? message : m)) }
          : n === 0
            ? { ...page, items: [...page.items, message] }
            : page,
      ),
    };
  });
}

export function useQuickReplies(enabled = true) {
  return useQuery({
    queryKey: keys.quickReplies,
    queryFn: ({ signal }) => api.get<QuickReply[]>('/quick-replies', undefined, { signal }),
    enabled,
    staleTime: 60_000,
  });
}

export interface MetaTemplates {
  items: MetaTemplate[];
  syncedAt: string | null;
}

export function useMetaTemplates(connectionId: string | undefined) {
  return useQuery({
    queryKey: keys.templates(connectionId ?? ''),
    queryFn: ({ signal }) =>
      api.get<MetaTemplates>(`/whatsapp/connections/${connectionId}/templates`, undefined, { signal }),
    enabled: !!connectionId,
    staleTime: 60_000,
  });
}

/** Identificador do envio, criado na tela: repetir com o mesmo valor não manda a mensagem duas vezes. */
export const newClientId = () =>
  typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
