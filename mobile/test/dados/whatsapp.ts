import type { Group, Participant } from '@/features/whatsapp/groups';
import type {
  ConnectionLite,
  Conversation,
  ConversationDetail,
  Message,
  Summary,
} from '@/features/whatsapp/types';
import { person } from '../telas';

/** Dados fictícios do WhatsApp do escritório. Nomes e números inventados. */

/** Coordenadora de um escritório com o WhatsApp ligado. */
export const ATTENDANT = person({ features: { whatsapp: true } });

export const connection = (changes: Partial<ConnectionLite> = {}): ConnectionLite => ({
  id: 'n1',
  name: 'Recepção',
  displayPhone: '(11) 90000-0000',
  mode: 'QR',
  status: 'ACTIVE',
  suspended: false,
  aiMode: 'OFF',
  needsPin: false,
  historySync: null,
  historyProgress: null,
  groups: true,
  ...changes,
});

export const summary = (changes: Partial<Summary> = {}): Summary => ({
  connections: [connection()],
  unread: 0,
  mine: 0,
  unassigned: 0,
  lists: [],
  transcription: false,
  ai: false,
  groups: true,
  ...changes,
});

export const conversation = (changes: Partial<Conversation> = {}): Conversation => ({
  id: 'w1',
  connectionId: 'n1',
  phone: '(11) 90000-0001',
  profileName: 'Marina',
  name: 'Marina Prates',
  contact: { id: 'c1', name: 'Marina Prates', isClient: true },
  assignedTo: null,
  status: 'OPEN',
  aiState: 'HUMAN',
  handoffReason: null,
  unread: 0,
  lastMessageAt: '2026-12-22T14:00:00.000Z',
  lastPreview: 'Bom dia',
  lastDirection: 'IN',
  windowEndsAt: null,
  blocked: false,
  lists: [],
  pinned: false,
  favorite: false,
  muted: false,
  markedUnread: false,
  isGroup: false,
  photoAt: null,
  ...changes,
});

export const opened = (changes: Partial<ConversationDetail> = {}): ConversationDetail => ({
  ...conversation(),
  matter: null,
  secrecy: false,
  suggestions: [],
  ...changes,
});

const GROUP = {
  id: 'g1',
  name: 'Obra da Rua Um',
  phone: null,
  profileName: null,
  contact: null,
  isGroup: true,
} as const;
export const groupRow = (changes: Partial<Conversation> = {}): Conversation =>
  conversation({ ...GROUP, group: { size: 3, left: false, admin: true, canSend: true }, ...changes });
export const openedGroup = (changes: Partial<ConversationDetail> = {}): ConversationDetail =>
  opened({
    ...GROUP,
    group: { size: 3, left: false, admin: true, canSend: true, members: 'Ana, ~Bruno, Você' },
    ...changes,
  });

const member = (changes: Partial<Participant> & Pick<Participant, 'id' | 'name'>): Participant => ({
  phone: null,
  saved: true,
  me: false,
  contactId: null,
  role: 'MEMBER',
  number: null,
  ...changes,
});
export const group = (changes: Partial<Group> = {}): Group => ({
  id: 'g1',
  subject: 'Obra da Rua Um',
  description: 'Avisos da obra.',
  photoAt: null,
  createdAt: '2026-12-01T12:00:00.000Z',
  createdBy: 'Ana',
  size: 3,
  left: false,
  admin: true,
  can: { edit: true, send: true, add: true, manage: true },
  settings: {
    infoAdminsOnly: false,
    messagesAdminsOnly: false,
    membersCanAdd: true,
    membersCanShareHistory: true,
    approvalRequired: false,
  },
  participants: [
    member({ id: 'p0', name: 'Você', me: true, role: 'ADMIN' }),
    member({ id: 'p1', name: 'Ana', role: 'OWNER', contactId: 'c-ana', number: '5511900000002' }),
    member({ id: 'p2', name: '~Bruno', saved: false, phone: '(11) 90000-0003', number: '5511900000003' }),
  ],
  ...changes,
});

export const message = (id: string, changes: Partial<Message> = {}): Message => ({
  id,
  clientId: null,
  direction: 'IN',
  origin: 'CUSTOMER',
  type: 'text',
  body: 'Bom dia',
  payload: null,
  media: null,
  transcript: null,
  transcriptStatus: null,
  replyTo: null,
  reactions: {},
  status: 'RECEIVED',
  error: null,
  sentBy: null,
  sentAt: '2026-12-22T14:00:00.000Z',
  edited: false,
  revoked: false,
  ...changes,
});
/** Do escritório. */
export const answer = (id: string, changes: Partial<Message> = {}) =>
  message(id, { direction: 'OUT', origin: 'OFFICE', status: 'READ', sentBy: 'Carla Mendes', ...changes });

export const list = (items: Conversation[]) => ({ items, nextCursor: null, total: items.length });
export const thread = (...items: Message[]) => ({ items, hasMore: false });
