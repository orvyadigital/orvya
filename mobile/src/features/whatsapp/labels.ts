import type { Box, ConnectionLite, Conversation, GroupLite, Summary } from './types';

export type ListBox = Exclude<Box, 'ANY'>;

export const BOXES: { value: ListBox; label: string; empty: string }[] = [
  { value: 'ALL', label: 'Todas', empty: 'Nenhuma conversa em aberto' },
  { value: 'UNREAD', label: 'Não lidas', empty: 'Nenhuma conversa não lida' },
  { value: 'FAVORITES', label: 'Favoritas', empty: 'Nenhuma conversa favorita' },
  { value: 'GROUPS', label: 'Grupos', empty: 'Nenhum grupo' },
  { value: 'MINE', label: 'Minhas', empty: 'Nenhuma conversa com você' },
  { value: 'UNASSIGNED', label: 'Sem responsável', empty: 'Nenhuma conversa sem responsável' },
  { value: 'CLOSED', label: 'Arquivadas', empty: 'Nenhuma conversa arquivada' },
];

/** Os filtros da lista: "Grupos" só quando algum número do escritório os atende. */
export const boxesOf = (summary: Summary | undefined) =>
  BOXES.filter(({ value }) => value !== 'GROUPS' || !!summary?.groups);

export const boxCount = (summary: Summary, box: ListBox): number =>
  box === 'UNREAD'
    ? summary.unread
    : box === 'MINE'
      ? summary.mine
      : box === 'UNASSIGNED'
        ? summary.unassigned
        : 0;

export const isUnread = ({ unread, markedUnread }: Pick<Conversation, 'unread' | 'markedUnread'>) =>
  unread > 0 || markedUnread;

/** O número está enviando: responde e começa conversa. */
export const canSend = ({ status, suspended, needsPin }: ConnectionLite) =>
  status === 'ACTIVE' && !suspended && !needsPin;

/** Por que não dá para escrever nesta conversa; `null` quando dá. */
export function blockedReason(
  connection: ConnectionLite | undefined,
  canWrite: boolean,
  contactBlocked: boolean,
  group?: GroupLite | null,
): string | null {
  if (!canWrite) return 'Seu acesso é só de leitura.';
  if (group?.left) return 'Você não pode enviar mensagens a este grupo porque não faz mais parte dele.';
  if (contactBlocked)
    return 'Este contato está bloqueado. Para voltar a conversar, use Desbloquear nas opções da conversa.';
  if (!connection || connection.status === 'DISCONNECTED')
    return 'Este número foi desconectado do Orvya. As mensagens ficam guardadas aqui.';
  if (connection.status === 'RECONNECT_REQUIRED')
    return 'Este número perdeu a conexão. Um administrador precisa conectar de novo no Orvya pelo computador, em Configurações › Integrações.';
  if (connection.suspended) return 'Este número passou do limite do plano: recebe mensagens, mas não envia.';
  if (connection.needsPin)
    return 'Falta um administrador informar o PIN deste número no Orvya pelo computador, em Configurações › Integrações.';
  if (group && !group.canSend) return 'Somente administradores do grupo podem enviar mensagens.';
  return null;
}
