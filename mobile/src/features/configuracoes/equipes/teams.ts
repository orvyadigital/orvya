import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { LookupItem } from '@/components/Select';
import { api } from '@/lib/api';

/** Equipe do escritório (GET /office/teams), com as pessoas em ordem de nome. */
export interface OfficeTeam {
  id: string;
  name: string;
  members: { userId: string; name: string }[];
}

export const teamsQuery = queryOptions({
  queryKey: ['office', 'teams'],
  queryFn: ({ signal }) => api.get<OfficeTeam[]>('/office/teams', undefined, { signal }),
});

export interface TeamValues {
  name: string;
  /**
   * Pessoas da equipe. Quem foi desativado depois de entrar continua aqui, mesmo sem aparecer na pesquisa: o servidor só
   * aceita a pessoa inativa que já era da equipe.
   */
  memberIds: LookupItem[];
}

export const teamValues = (team?: OfficeTeam): TeamValues => ({
  name: team?.name ?? '',
  memberIds: team?.members.map((member) => ({ id: member.userId, label: member.name })) ?? [],
});

const schema = z.object({
  name: z.string().trim().min(1, 'Obrigatório').max(80, 'Máximo de 80 caracteres'),
  memberIds: z.array(z.string()).min(1, 'Adicione pelo menos uma pessoa'),
});

/**
 * O PUT troca a equipe inteira: o que mudou no formulário é aplicado à equipe como está agora, para não trazer de volta
 * quem outro administrador retirou com ele aberto.
 */
export function teamToSave({ name, memberIds }: TeamValues, opened: OfficeTeam, now: OfficeTeam) {
  const before = opened.members.map((member) => member.userId);
  const chosen = memberIds.map((member) => member.id);
  const removed = before.filter((id) => !chosen.includes(id));
  const kept = now.members.map((member) => member.userId).filter((id) => !removed.includes(id));
  const added = chosen.filter((id) => !before.includes(id));
  return {
    name: name.trim() === opened.name ? now.name : name.trim(),
    memberIds: [...new Set([...kept, ...added])],
  };
}

export const parseTeam = ({ name, memberIds }: TeamValues) =>
  schema.safeParse({ name, memberIds: memberIds.map((member) => member.id) });
