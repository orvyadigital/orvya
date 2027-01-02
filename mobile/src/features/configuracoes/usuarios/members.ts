import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { ACCESS_PROFILES, type AccessProfile } from '@orvya/shared';
import type { BadgeTone } from '@/components/Badge';
import { api } from '@/lib/api';
import { ApiError } from '@/lib/errors';
import { date, plural } from '@/lib/format';

/** Usuário do escritório (GET /office/members). `id` é o vínculo com o escritório; `userId`, a pessoa. */
export interface OfficeMember {
  id: string;
  userId: string;
  /** Num convite pendente, o nome digitado no convite. */
  name: string;
  email: string;
  profile: AccessProfile;
  isAdmin: boolean;
  canAccessFinancial: boolean;
  canAccessHonoraries: boolean;
  status: 'INVITED' | 'ACTIVE' | 'INACTIVE';
  inviteExpiresAt: string | null;
  /** Desativado sem nunca ter aceitado: só volta a valer com um novo convite. */
  inviteCancelled: boolean;
  isMe: boolean;
  /** Atividades em aberto que dependem da pessoa: as dela e as de equipe em que mais ninguém está ativo. */
  openActivities?: number;
}

/** Vagas de usuário do escritório: contam os ativos e os convidados. */
export interface Seats {
  max: number;
  used: number;
  available: number;
}

export const membersQuery = queryOptions({
  queryKey: ['office', 'members'],
  queryFn: ({ signal }) => api.get<OfficeMember[]>('/office/members', undefined, { signal }),
});

export const seatsQuery = queryOptions({
  queryKey: ['office', 'usage'],
  queryFn: ({ signal }) => api.get<{ seats: Seats }>('/office/usage', undefined, { signal }),
  select: (usage) => usage.seats,
});

export const MEMBER_STATUS: Record<OfficeMember['status'], { label: string; tone: BadgeTone }> = {
  ACTIVE: { label: 'Ativo', tone: 'success' },
  INVITED: { label: 'Convite enviado', tone: 'warning' },
  INACTIVE: { label: 'Inativo', tone: 'neutral' },
};

/** Validade do convite, ou por que o acesso só volta com outro convite. */
export function inviteNote(member: OfficeMember, now = new Date()): string | null {
  if (member.inviteCancelled) return 'Convite cancelado';
  if (member.status !== 'INVITED' || !member.inviteExpiresAt) return null;
  return new Date(member.inviteExpiresAt) < now
    ? 'Convite expirado'
    : `Válido até ${date(member.inviteExpiresAt)}`;
}

/** Acessos além do perfil. O financeiro inclui os honorários. */
export const extraAccess = (member: OfficeMember): string[] => [
  ...(member.isAdmin ? ['Admin'] : []),
  ...(member.canAccessFinancial ? ['Financeiro'] : []),
  ...(member.canAccessHonoraries || member.canAccessFinancial ? ['Honorários'] : []),
];

/** Sem vaga, o app só diz como liberar uma. Quem passou do limite precisa desativar mais de um usuário. */
export function noSeatsText({ used, max }: Pick<Seats, 'used' | 'max'>): string {
  const excess = Math.max(1, used - max + 1);
  return `O escritório está com todas as vagas de usuário ocupadas. Desative ${excess === 1 ? 'um usuário' : `${excess} usuários`} para liberar uma vaga.`;
}

/** A recusa por falta de vaga, com o texto do app no lugar do que fala de plano. */
export function seatError(error: unknown): unknown {
  if (!(error instanceof ApiError) || error.code !== 'PLAN_LIMIT_REACHED') return error;
  const { used = 0, max = 0 } = (error.details ?? {}) as Partial<Seats>;
  return new ApiError(error.status, 'NO_SEATS', noSeatsText({ used, max }));
}

/** O que a desativação devolve quando as atividades em aberto passam a outra pessoa. */
export interface TransferResult {
  transferredActivities?: number;
  /** De processo restrito que quem recebe não vê: continuam com quem saiu. */
  keptActivities?: number;
  /** Equipes que ficariam sem ninguém ativo: quem recebe entrou nelas. */
  joinedTeams?: { name: string }[];
  /** Equipes sem ninguém ativo em que quem recebe não entrou, porque veria os processos restritos delas. */
  keptTeams?: { name: string }[];
}

const namesOf = (teams: { name: string }[]) => {
  const names = teams.map((team) => team.name);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names.at(-1)}` : names[0];
};

/** O que passou de `from` para `to` e o que ficou para trás, com os textos do web. */
export function transferReport(result: TransferResult, from: string, to: string) {
  const { transferredActivities: moved = 0, keptActivities: kept = 0 } = result;
  const { joinedTeams: joined = [], keptTeams: alone = [] } = result;
  const received = [
    moved > 0 && `${plural(moved, 'atividade passou', 'atividades passaram')} para ${to}.`,
    joined.length > 0 &&
      `${to} entrou ${joined.length === 1 ? 'na equipe' : 'nas equipes'} ${namesOf(joined)}, que ${joined.length === 1 ? 'ficaria' : 'ficariam'} sem ninguém ativo.`,
  ].filter(Boolean);
  const left = [
    kept > 0 &&
      `${plural(kept, 'atividade continua', 'atividades continuam')} com ${from}: ${to} não vê ${kept === 1 ? 'o processo restrito dela' : 'os processos restritos delas'}.`,
    alone.length > 0 &&
      `${alone.length === 1 ? `A equipe ${namesOf(alone)} continua` : `As equipes ${namesOf(alone)} continuam`} sem ninguém ativo: ao entrar, ${to} veria os processos restritos ${alone.length === 1 ? 'dela' : 'delas'}.`,
  ].filter(Boolean);
  return {
    text: [...(received.length ? received : [`Nenhuma atividade passou para ${to}.`]), ...left].join(' '),
    warning: left.length > 0,
  };
}

// ---------------------------------------------------------------- formulário

export interface MemberValues {
  name: string;
  email: string;
  profile: AccessProfile;
  isAdmin: boolean;
  canAccessFinancial: boolean;
  canAccessHonoraries: boolean;
}

export const memberValues = (member?: OfficeMember): MemberValues => ({
  name: member?.name ?? '',
  email: member?.email ?? '',
  profile: member?.profile ?? 'COLLABORATOR',
  isAdmin: member?.isAdmin ?? false,
  canAccessFinancial: member?.canAccessFinancial ?? false,
  canAccessHonoraries: member?.canAccessHonoraries ?? false,
});

const access = {
  profile: z.enum(ACCESS_PROFILES),
  isAdmin: z.boolean(),
  canAccessFinancial: z.boolean(),
  canAccessHonoraries: z.boolean(),
};

const inviteSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome.'),
  email: z.string().trim().toLowerCase().email('E-mail inválido.'),
  ...access,
});

/**
 * O convite leva o nome e o email; na edição eles são da própria pessoa e não vão. Dela vai só o que mudou: o que outro
 * administrador alterou enquanto o formulário estava aberto fica como ele deixou. Colaborador nunca é administrador.
 */
export function parseMember(values: MemberValues, member?: OfficeMember) {
  const body = { ...values, isAdmin: values.profile !== 'COLLABORATOR' && values.isAdmin };
  if (!member) return inviteSchema.safeParse(body);
  const opened: Record<string, unknown> = { ...memberValues(member) };
  const changes = Object.entries(body).filter(([field, value]) => value !== opened[field]);
  return z.object(access).partial().safeParse(Object.fromEntries(changes));
}
