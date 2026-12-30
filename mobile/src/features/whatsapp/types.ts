import type { TagRef } from '@/features/etiquetas/api';

/** WhatsApp do escritório: os mesmos tipos do web, de `backend/app/Modules/WhatsApp` e das respostas rápidas. */

/** `QR`: aparelho conectado por QR Code, sem modelos nem prazo de 24 horas. */
export type ConnectionMode = 'COEXISTENCE' | 'CLOUD' | 'QR';
export type ConnectionStatus = 'ACTIVE' | 'RECONNECT_REQUIRED' | 'DISCONNECTED';
export type AiMode = 'OFF' | 'SUGGEST' | 'AUTO';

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
  /** O número entra em grupos e cria grupos: só por QR Code, com os grupos ligados. Ausente numa API anterior. */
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
  /** Algum número atende grupos. Ausente numa API anterior. */
  groups?: boolean;
}

/** `CLOSED`: arquivadas. `ANY`: todas, para escolher o destino de um encaminhamento. */
export type Box = 'MINE' | 'UNASSIGNED' | 'UNREAD' | 'FAVORITES' | 'GROUPS' | 'ALL' | 'CLOSED' | 'ANY';

/** O número do escritório num grupo. */
export interface GroupLite {
  size: number;
  left: boolean;
  admin: boolean;
  canSend: boolean;
  /** "Ana, Bruno, Você": só na conversa aberta. */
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
  /** A última mensagem, com o tipo e a situação do envio. Ausente numa API anterior, que só manda a prévia pronta. */
  lastMessage?: (Quoted & { status: MessageStatus }) | null;
  windowEndsAt: string | null;
  blocked: boolean;
  lists: TagRef[];
  /** Só da própria pessoa. */
  pinned: boolean;
  favorite: boolean;
  muted: boolean;
  markedUnread: boolean;
  /** Só no número por QR Code. Ausentes numa API anterior. */
  isGroup?: boolean;
  /** Falta também num grupo que o WhatsApp ainda não descreveu. */
  group?: GroupLite;
  /** Quando a foto do perfil foi guardada; muda com ela. */
  photoAt?: string | null;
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
  /** Quem escreveu, num grupo. */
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
  transcript: string | null;
  transcriptStatus: 'PENDING' | 'DONE' | 'FAILED' | 'OFF' | null;
  replyTo: Quoted | null;
  reactions: Partial<Record<'in' | 'out', string>>;
  status: MessageStatus;
  error: string | null;
  sentBy: string | null;
  /** Quem escreveu, nas mensagens de grupo; "~Nome" para quem não está salvo. Os campos do grupo faltam numa API anterior. */
  author?: string | null;
  /** Endereço de quem escreveu: a cor do nome sai dele. */
  authorId?: string | null;
  /** Só de quem não está salvo. */
  authorPhone?: string | null;
  authorContactId?: string | null;
  /** Os trechos do texto que marcam alguém ("@Ana"). */
  mentions?: string[];
  mentionsMe?: boolean;
  /** Quem reagiu, e com o quê. */
  reactors?: Reactor[];
  /** Texto do aviso, quando `type` é `notice`. */
  notice?: string | null;
  sentAt: string;
  edited: boolean;
  revoked: boolean;
}

export interface Reactor {
  emoji: string;
  name: string;
  me: boolean;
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
