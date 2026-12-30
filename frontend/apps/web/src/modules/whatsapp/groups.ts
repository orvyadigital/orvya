import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { keys, type ConversationDetail } from './api';
import type { Mention } from './mentions';

/** Grupos do WhatsApp, só nos números por QR Code: `backend/app/Modules/WhatsApp/GroupsController.php`. */

export interface Participant {
  id: string;
  name: string;
  /** Só de quem não está salvo. */
  phone: string | null;
  saved: boolean;
  me: boolean;
  contactId: string | null;
  role: 'OWNER' | 'ADMIN' | 'MEMBER';
  /** Só os dígitos, para abrir a conversa. */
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

export interface Receipts {
  read: Receipt[];
  delivered: Receipt[];
  pending: number;
}
export interface Receipt {
  id: string;
  name: string;
  phone: string | null;
  at: string;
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

export const groupPath = (id: string) => `/whatsapp/conversations/${id}/group`;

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
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ run }: { run: () => Promise<Group>; done?: string }) => run(),
    onSuccess: (group, { done }) => {
      qc.setQueryData(keys.group(id), group);
      void qc.invalidateQueries({ queryKey: keys.detail(id) });
      void qc.invalidateQueries({ queryKey: keys.lists });
      if (done) toast.success(done);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

/** Conversa só com uma pessoa do grupo, pelo mesmo número do escritório. */
export function useStartPrivate(connectionId: string, onOpen: (id: string) => void) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (phone: string) =>
      api.post<ConversationDetail>('/whatsapp/conversations', { connectionId, phone }),
    onSuccess: (c) => {
      qc.setQueryData(keys.detail(c.id), c);
      void qc.invalidateQueries({ queryKey: keys.lists });
      onOpen(c.id);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}

/** Como cada pessoa é marcada no texto. Dois membros com o mesmo nome levam também o telefone. */
export function mentionables(people: Participant[]): Mention[] {
  const names = new Map<string, number>();
  for (const p of people) names.set(p.name, (names.get(p.name) ?? 0) + 1);
  return people
    .filter((p) => !p.me)
    .map((p) => ({ id: p.id, name: names.get(p.name)! > 1 && p.number ? `${p.name} ${p.number}` : p.name }));
}

/** "Fulano (11) 9…: só entra no grupo pelo link de convite." */
export const notAddedText = (failed: NotAdded[]) => failed.map((f) => `${f.phone}: ${f.reason}.`).join(' ');
