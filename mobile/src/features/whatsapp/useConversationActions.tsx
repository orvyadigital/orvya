import { windowOpen } from '@orvya/shared/whatsapp';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type { MenuAction } from '@/components/Menu';
import { useToast } from '@/components/Toast';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { ask, confirm } from '@/lib/dialogs';
import { haptics } from '@/lib/haptics';
import { changeConversation, keys, refreshConversations } from './api';
import { setDraft } from './drafts';
import { isUnread } from './labels';
import { ListsSheet } from './ListsSheet';
import { forget } from './outbox';
import type { Conversation, ConversationDetail, Summary } from './types';

type Mute = 'HOURS_8' | 'WEEK' | 'ALWAYS';

export type ConversationCare = ReturnType<ReturnType<typeof useConversationActions>['careOf']>;

const pathOf = ({ id }: Conversation) => `/whatsapp/conversations/${id}`;

/** O que se faz com uma conversa, na lista e dentro dela. A tela muda na hora e volta atrás se o servidor recusar. */
export function useConversationActions(summary: Summary | undefined, onDeleted?: (id: string) => void) {
  const client = useQueryClient();
  const toast = useToast();
  const perms = usePerms();
  const [listing, setListing] = useState<Conversation | null>(null);
  const canEdit = !perms.readOnly && perms.can('records.create');
  const canErase = !perms.readOnly && perms.can('records.editOthers');

  /** Devolve se deu certo. */
  const run = async (
    conversation: Conversation,
    change: Partial<Conversation>,
    request: () => Promise<ConversationDetail | void>,
    done?: string,
  ): Promise<boolean> => {
    const before = Object.fromEntries(
      Object.keys(change).map((key) => [key, conversation[key as keyof Conversation]]),
    ) as Partial<Conversation>;
    changeConversation(client, conversation.id, change);
    try {
      const detail = await request();
      if (detail) client.setQueryData(keys.detail(conversation.id), detail);
      if (done) toast.success(done);
      return true;
    } catch (error) {
      changeConversation(client, conversation.id, before);
      toast.error(error);
      return false;
    } finally {
      void refreshConversations(client);
    }
  };
  const state = (
    conversation: Conversation,
    change: Partial<Conversation>,
    patch: { pinned?: boolean; favorite?: boolean; unread?: boolean; mute?: Mute | null },
  ) => {
    haptics.selection();
    return run(conversation, change, () =>
      api.patch<ConversationDetail>(`${pathOf(conversation)}/state`, patch),
    );
  };

  const archive = (conversation: Conversation) => {
    const open = conversation.status === 'OPEN';
    return run(
      conversation,
      { status: open ? 'CLOSED' : 'OPEN' },
      () => api.patch<ConversationDetail>(pathOf(conversation), { status: open ? 'CLOSED' : 'OPEN' }),
      open ? 'Conversa arquivada.' : 'Conversa desarquivada.',
    );
  };
  const togglePin = (conversation: Conversation) =>
    void state(conversation, { pinned: !conversation.pinned }, { pinned: !conversation.pinned });
  const toggleFavorite = (conversation: Conversation) =>
    void state(conversation, { favorite: !conversation.favorite }, { favorite: !conversation.favorite });
  const toggleRead = (conversation: Conversation) => {
    if (!isUnread(conversation)) return void state(conversation, { markedUnread: true }, { unread: true });
    haptics.selection();
    void run(conversation, { unread: 0, markedUnread: false }, async () => {
      await api.post(`${pathOf(conversation)}/read`);
    });
  };
  const toggleMute = async (conversation: Conversation) => {
    if (conversation.muted) return void state(conversation, { muted: false }, { mute: null });
    const mute = await ask<Mute>({
      title: 'Silenciar notificações',
      message: 'Só para você. As mensagens continuam chegando.',
      answers: [
        { value: 'HOURS_8', label: '8 horas' },
        { value: 'WEEK', label: '1 semana' },
        { value: 'ALWAYS', label: 'Sempre' },
      ],
    });
    if (mute) void state(conversation, { muted: true }, { mute });
  };
  const connectionOf = ({ connectionId }: Conversation) =>
    summary?.connections.find(({ id }) => id === connectionId);
  const isConnected = (conversation: Conversation) => connectionOf(conversation)?.status === 'ACTIVE';
  const isQr = (conversation: Conversation) => connectionOf(conversation)?.mode === 'QR';
  const toggleBlock = async (conversation: Conversation) => {
    const { blocked, name } = conversation;
    const qr = isQr(conversation);
    const confirmed = await confirm(
      blocked
        ? {
            title: `Desbloquear ${name}?`,
            message: qr
              ? 'O escritório volta a receber avisos e a poder escrever para esta pessoa.'
              : 'A pessoa volta a poder escrever para este número do escritório.',
            confirmLabel: 'Desbloquear',
          }
        : {
            title: `Bloquear ${name}?`,
            message: qr
              ? 'Ninguém do escritório recebe avisos desta conversa nem envia mensagens por ela até desbloquear. Para a pessoa parar de escrever para o número, bloqueie também no celular.'
              : 'A pessoa não consegue mais escrever para este número do escritório, e ninguém do escritório envia mensagens a ela até desbloquear.',
            confirmLabel: 'Bloquear',
            destructive: true,
          },
    );
    if (confirmed)
      void run(
        conversation,
        {},
        () => api.post<ConversationDetail>(`${pathOf(conversation)}/block`, { blocked: !blocked }),
        blocked ? 'Contato desbloqueado.' : 'Contato bloqueado.',
      );
  };
  const clear = async (conversation: Conversation) => {
    const confirmed = await confirm({
      title: 'Limpar esta conversa?',
      message: `As mensagens, os arquivos e as notas internas da conversa com ${conversation.name} são apagados do Orvya para todo o escritório. ${conversation.isGroup ? 'No WhatsApp' : 'No celular do cliente'} nada muda. Não dá para desfazer.`,
      confirmLabel: 'Limpar conversa',
      destructive: true,
    });
    if (!confirmed) return;
    const cleared = await run(
      conversation,
      {},
      () => api.post<void>(`${pathOf(conversation)}/clear`),
      'Conversa limpa.',
    );
    if (cleared) void client.invalidateQueries({ queryKey: keys.conversation(conversation.id) });
  };
  const erase = async (conversation: Conversation) => {
    const confirmed = await confirm({
      title: 'Apagar esta conversa?',
      message: `A conversa com ${conversation.name} sai do Orvya para todo o escritório, com as mensagens, os arquivos e as notas internas. ${conversation.isGroup ? 'O processo continua, e o número também continua no grupo: a próxima mensagem abre a conversa de novo.' : 'O contato e o processo continuam. Se a pessoa escrever de novo, começa outra conversa.'} Não dá para desfazer.`,
      confirmLabel: 'Apagar conversa',
      destructive: true,
    });
    if (!confirmed) return;
    const erased = await run(
      conversation,
      {},
      () => api.del<void>(pathOf(conversation)),
      'Conversa apagada.',
    );
    if (!erased) return;
    forget(conversation.id);
    setDraft(conversation.id, '', null);
    onDeleted?.(conversation.id);
    client.removeQueries({ queryKey: keys.conversation(conversation.id) });
  };

  /** Cada opção da conversa, pelo nome: as telas de dados as põem em cartões. */
  const careOf = (conversation: Conversation) => {
    const { status, muted, pinned, favorite, lists, blocked, windowEndsAt, lastMessageAt } = conversation;
    const archived = status === 'CLOSED';
    const unread = isUnread(conversation);
    return {
      read: {
        label: unread ? 'Marcar como lida' : 'Marcar como não lida',
        icon: unread ? 'envelope-open' : 'envelope',
        onPress: () => toggleRead(conversation),
      },
      pin: {
        label: pinned ? 'Desafixar conversa' : 'Fixar conversa',
        icon: 'pin',
        hidden: archived,
        onPress: () => togglePin(conversation),
      },
      mute: {
        label: muted ? 'Reativar notificações' : 'Silenciar notificações',
        icon: muted ? 'bell' : 'bell-slash',
        onPress: () => void toggleMute(conversation),
      },
      favorite: {
        label: favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos',
        icon: 'star',
        onPress: () => toggleFavorite(conversation),
      },
      lists: {
        label: lists.length ? 'Alterar listas' : 'Adicionar à lista',
        icon: 'tag',
        hidden: !canEdit,
        onPress: () => setListing(conversation),
      },
      archive: {
        label: archived ? 'Desarquivar conversa' : 'Arquivar conversa',
        icon: 'archive',
        hidden: !canEdit,
        onPress: () => void archive(conversation),
      },
      block: {
        // A Meta só aceita bloquear quem escreveu nas últimas 24 horas. Por QR Code, o bloqueio é só do Orvya.
        label: blocked ? 'Desbloquear' : 'Bloquear',
        icon: 'ban',
        divided: true,
        hidden:
          !canEdit ||
          !isConnected(conversation) ||
          !!conversation.isGroup ||
          (!blocked && !isQr(conversation) && !windowOpen(windowEndsAt)),
        onPress: () => void toggleBlock(conversation),
      },
      clear: {
        label: 'Limpar conversa',
        icon: 'times-circle',
        destructive: true,
        hidden: !canErase || !lastMessageAt,
        onPress: () => void clear(conversation),
      },
      erase: {
        label: 'Apagar conversa',
        icon: 'trash-alt',
        destructive: true,
        hidden: !canErase || blocked,
        onPress: () => void erase(conversation),
      },
    } satisfies Record<string, MenuAction>;
  };
  /** As opções da conversa num menu, na ordem do WhatsApp. */
  const menuOf = (conversation: Conversation): MenuAction[] => Object.values(careOf(conversation));

  const sheet: ReactNode = (
    <ListsSheet
      conversation={listing}
      onClose={() => setListing(null)}
      onSave={(conversation, tagIds) =>
        run(conversation, {}, () => api.put<ConversationDetail>(`${pathOf(conversation)}/lists`, { tagIds }))
      }
    />
  );
  return { menuOf, careOf, archive, togglePin, toggleRead, toggleMute, canEdit, sheet };
}
