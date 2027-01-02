import { fold } from '@orvya/shared/whatsapp';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { unconfirmed } from '@/lib/errors';
import { keys, refreshConversations } from './api';
import { EVERYONE, type Mention } from './mentions';
import type { ConnectionLite, Conversation, ConversationDetail } from './types';

/** Grupos do WhatsApp, só nos números por QR Code: `backend/app/Modules/WhatsApp/GroupsController.php`. */

export interface Participant {
  id: string;
  name: string;
  /** Só de quem não está salvo e tem outro nome. */
  phone: string | null;
  saved: boolean;
  me: boolean;
  contactId: string | null;
  role: 'OWNER' | 'ADMIN' | 'MEMBER';
  /** Só os dígitos, para começar uma conversa. */
  number: string | null;
}

export interface GroupSettings {
  infoAdminsOnly: boolean;
  messagesAdminsOnly: boolean;
  membersCanAdd: boolean;
  membersCanShareHistory: boolean;
  approvalRequired: boolean;
}

export interface Group {
  id: string;
  subject: string | null;
  description: string | null;
  photoAt: string | null;
  createdAt: string | null;
  createdBy: string | null;
  size: number;
  left: boolean;
  admin: boolean;
  /** O que o número do escritório pode fazer no grupo. */
  can: { edit: boolean; send: boolean; add: boolean; manage: boolean };
  settings: GroupSettings;
  participants: Participant[];
}

export interface Receipt {
  id: string;
  name: string;
  phone: string | null;
  at: string;
}

export interface Receipts {
  read: Receipt[];
  delivered: Receipt[];
  /** Quantas pessoas ainda não receberam. */
  pending: number;
}

export interface JoinRequest {
  id: string;
  name: string;
  phone: string | null;
  at: string | null;
}

/** Quem não pôde entrar no grupo, e por quê. */
export interface NotAdded {
  phone: string;
  reason: string;
}

/** Pessoas por vez, ao criar um grupo ou adicionar a ele: o mesmo limite do servidor. */
export const MAX_PEOPLE = 30;
export const SUBJECT_MAX = 100;
export const DESCRIPTION_MAX = 2048;

export const groupPath = (id: string) => `/whatsapp/conversations/${id}/group`;

/** O número cria grupos e entra neles. */
export const hasGroups = (connection: ConnectionLite | undefined) => !!connection?.groups;

export const membersLabel = (size: number) => (size === 1 ? '1 membro' : `${size} membros`);

/** "Ana: …" antes da prévia, nas mensagens dos outros num grupo. */
export const previewAuthor = ({ isGroup, lastMessage }: Pick<Conversation, 'isGroup' | 'lastMessage'>) =>
  isGroup && lastMessage?.direction === 'IN' && lastMessage.author ? lastMessage.author : null;

/** Como cada pessoa é marcada no texto. Dois membros com o mesmo nome levam também o telefone. */
export function mentionables(people: Participant[]): Mention[] {
  const names = new Map<string, number>();
  for (const { name } of people) names.set(name, (names.get(name) ?? 0) + 1);
  const others = people
    .filter(({ me }) => !me)
    .map(({ id, name, number }) => ({
      id,
      name: names.get(name)! > 1 && number ? `${name} ${number}` : name,
    }));
  return others.length ? [EVERYONE, ...others] : [];
}

/** Membros pelo nome ou por um pedaço do telefone. */
export function matchMembers(people: Participant[], query: string): Participant[] {
  const term = fold(query.trim());
  if (!term) return people;
  const digits = term.replace(/\D/g, '');
  return people.filter(
    ({ name, number }) => fold(name).includes(term) || (digits.length > 2 && !!number?.includes(digits)),
  );
}

/** "(11) 90000-0000: só entra no grupo pelo link de convite." */
export const notAddedText = (failed: NotAdded[]) =>
  failed.map(({ phone, reason }) => `${phone}: ${reason.replace(/\.$/, '')}.`).join(' ');

export function useGroup(id: string, enabled = true) {
  return useQuery({
    queryKey: keys.group(id),
    queryFn: ({ signal }) => api.get<Group>(groupPath(id), undefined, { signal }),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

/** Mudança no grupo: a resposta já é o grupo como ficou. */
export function useGroupChange(id: string) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ run }: { run: () => Promise<Group>; done?: string }) => run(),
    onSuccess: (group, { done }) => {
      client.setQueryData(keys.group(id), group);
      void client.invalidateQueries({ queryKey: keys.detail(id) });
      void client.invalidateQueries({ queryKey: keys.messages(id) });
      void client.invalidateQueries({ queryKey: keys.lists });
      if (done) toast.success(done);
    },
    onError: (error) => void toast.error(error),
  });
}

/** O servidor procura cada telefone no WhatsApp antes de mudar o grupo: com muita gente, passa de meio minuto. */
const WITH_PEOPLE = { timeout: 180_000 };

/** Põe pessoas num grupo e avisa quem não entrou. */
export function useAddPeople() {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ id, phones }: { id: string; phones: string[] }) =>
      api.post<{ group: Group; failed: NotAdded[] }>(`${groupPath(id)}/people`, { phones }, WITH_PEOPLE),
    onSuccess: ({ group, failed }, { id, phones }) => {
      client.setQueryData(keys.group(id), group);
      void refreshConversations(client, id);
      if (failed.length)
        toast.warning(
          `${failed.length === phones.length ? 'Ninguém entrou.' : 'Nem todos entraram.'} ${notAddedText(failed)}`,
        );
      else toast.success(phones.length === 1 ? 'Pessoa adicionada.' : 'Pessoas adicionadas.');
    },
    onError: (error) => void toast.error(unconfirmed(error)),
  });
}

/** `key` identifica o pedido: o mesmo, repetido depois de uma resposta perdida, devolve o grupo já criado. */
export const createGroup = (body: { connectionId: string; subject: string; phones: string[] }, key: string) =>
  api.post<ConversationDetail>('/whatsapp/groups', body, {
    ...WITH_PEOPLE,
    headers: { 'Idempotency-Key': key },
  });
