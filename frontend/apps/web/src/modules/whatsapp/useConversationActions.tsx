import { useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Icon, useConfirm, useToast, type MenuItem } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { keys, type Conversation, type ConversationDetail, type Summary } from './api';
import { closeNotifications } from './browserPush';
import { windowOpen } from './format';
import { useInboxCommands } from './InboxCommands';
import { ListsModal } from './ListsModal';

type StatePatch = {
  pinned?: boolean;
  favorite?: boolean;
  unread?: boolean;
  mute?: 'HOURS_8' | 'WEEK' | 'ALWAYS' | null;
};

/** Ações de uma conversa: as mesmas nos três pontos, no botão direito e no alto da conversa aberta. */
export function useConversationActions(
  summary: Summary,
  onDeleted: (id: string) => void,
): {
  items: (c: Conversation, opened?: boolean) => MenuItem[];
  editLists: (c: Conversation) => void;
  dialog: ReactNode;
} {
  const commands = useInboxCommands();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const perms = usePerms();
  const [listing, setListing] = useState<Conversation | null>(null);
  const canEdit = !perms.readOnly && perms.can('records.create');
  const canErase = !perms.readOnly && perms.can('records.editOthers');

  const action = useMutation({
    mutationFn: ({ run }: { id: string; run: () => Promise<ConversationDetail | void>; done?: string }) =>
      run(),
    onSuccess: (detail, { id, done }) => {
      if (detail) qc.setQueryData(keys.detail(id), detail);
      void qc.invalidateQueries({ queryKey: keys.lists });
      void qc.invalidateQueries({ queryKey: keys.summary });
      if (done) toast.success(done);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const base = (c: Conversation) => `/whatsapp/conversations/${c.id}`;
  const state = (c: Conversation, patch: StatePatch) =>
    action.mutate({ id: c.id, run: () => api.patch<ConversationDetail>(`${base(c)}/state`, patch) });

  const markRead = (c: Conversation) =>
    action.mutate({
      id: c.id,
      run: async () => {
        await api.post(`${base(c)}/read`);
        void closeNotifications(c.id);
        void qc.invalidateQueries({ queryKey: keys.detail(c.id) });
      },
    });
  const isQr = (c: Conversation) => summary.connections.find((n) => n.id === c.connectionId)?.mode === 'QR';
  const block = async (c: Conversation) => {
    const ok = await confirm(
      c.blocked
        ? {
            title: `Desbloquear ${c.name}?`,
            message: isQr(c)
              ? 'O escritório volta a receber avisos e a poder escrever para esta pessoa.'
              : 'A pessoa volta a poder escrever para este número do escritório.',
            confirmLabel: 'Desbloquear',
          }
        : {
            title: `Bloquear ${c.name}?`,
            message: isQr(c)
              ? 'Ninguém do escritório recebe avisos desta conversa nem envia mensagens por ela até desbloquear. Para a pessoa parar de escrever para o número, bloqueie também no celular.'
              : 'A pessoa não consegue mais escrever para este número do escritório, e ninguém do escritório envia mensagens a ela até desbloquear.',
            confirmLabel: 'Bloquear',
            danger: true,
          },
    );
    if (ok)
      action.mutate({
        id: c.id,
        run: () => api.post<ConversationDetail>(`${base(c)}/block`, { blocked: !c.blocked }),
        done: c.blocked ? 'Contato desbloqueado.' : 'Contato bloqueado.',
      });
  };
  const clear = async (c: Conversation) => {
    const ok = await confirm({
      title: 'Limpar esta conversa?',
      message: `As mensagens, os arquivos e as notas internas da conversa com ${c.name} são apagados do Orvya para todo o escritório. ${c.isGroup ? 'No WhatsApp' : 'No celular do cliente'} nada muda.`,
      warning: 'Não dá para desfazer.',
      confirmLabel: 'Limpar conversa',
      danger: true,
    });
    if (ok)
      action.mutate({
        id: c.id,
        run: async () => {
          await api.post(`${base(c)}/clear`);
          void qc.invalidateQueries({ queryKey: keys.conversation(c.id) });
        },
        done: 'Conversa limpa.',
      });
  };
  const erase = async (c: Conversation) => {
    const ok = await confirm({
      title: 'Apagar esta conversa?',
      message: `A conversa com ${c.name} sai do Orvya para todo o escritório, com as mensagens, os arquivos e as notas internas. O contato e o processo continuam. ${c.isGroup ? 'O número continua no grupo: a próxima mensagem abre a conversa de novo.' : 'Se a pessoa escrever de novo, começa outra conversa.'}`,
      warning: 'Não dá para desfazer.',
      confirmLabel: 'Apagar conversa',
      danger: true,
    });
    if (ok)
      action.mutate({
        id: c.id,
        run: async () => {
          await api.del(base(c));
          void closeNotifications(c.id);
          onDeleted(c.id);
          qc.removeQueries({ queryKey: keys.conversation(c.id) });
        },
        done: 'Conversa apagada.',
      });
  };

  /** `opened`: no alto da conversa, que já tem os botões de fechar e adiar. */
  const items = (c: Conversation, opened = false): MenuItem[] => {
    const closed = c.status === 'CLOSED';
    const unread = c.unread > 0 || c.markedUnread;
    const connected = summary.connections.find((n) => n.id === c.connectionId)?.status === 'ACTIVE';
    return [
      {
        label: closed ? 'Reabrir conversa' : 'Fechar conversa',
        icon: <Icon name={closed ? 'inbox' : 'archive'} />,
        hidden: !canEdit || opened,
        onClick: () => commands.change([c], { status: closed ? 'OPEN' : 'CLOSED' }),
      },
      {
        label: 'Atribuir',
        icon: <Icon name="user-plus" />,
        hidden: !canEdit,
        onClick: () => commands.assign([c]),
      },
      {
        label: c.snoozedUntil ? 'Trazer de volta agora' : 'Adiar',
        icon: <Icon name="moon" />,
        hidden: !canEdit || opened,
        onClick: () => (c.snoozedUntil ? commands.change([c], { snoozedUntil: null }) : commands.snooze([c])),
      },
      {
        label: c.priority ? 'Tirar a prioridade' : 'Marcar como prioridade',
        icon: <Icon name="flag" />,
        hidden: !canEdit,
        onClick: () => commands.change([c], { priority: !c.priority }),
      },
      {
        label: 'Etiquetas',
        icon: <Icon name="tag" />,
        hidden: !canEdit,
        onClick: () => setListing(c),
      },
      { separator: true },
      c.muted
        ? {
            label: 'Reativar notificações',
            icon: <Icon name="bell" />,
            onClick: () => state(c, { mute: null }),
          }
        : {
            label: 'Silenciar notificações',
            icon: <Icon name="bell-slash" />,
            items: [
              { label: '8 horas', onClick: () => state(c, { mute: 'HOURS_8' }) },
              { label: '1 semana', onClick: () => state(c, { mute: 'WEEK' }) },
              { label: 'Sempre', onClick: () => state(c, { mute: 'ALWAYS' }) },
            ],
          },
      {
        label: c.pinned ? 'Desafixar conversa' : 'Fixar conversa',
        icon: <Icon name="pin" />,
        hidden: closed,
        onClick: () => state(c, { pinned: !c.pinned }),
      },
      {
        label: unread ? 'Marcar como lida' : 'Marcar como não lida',
        icon: <Icon name={unread ? 'envelope-open' : 'envelope'} />,
        onClick: () => (unread ? markRead(c) : state(c, { unread: true })),
      },
      {
        label: c.favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos',
        icon: <Icon name="star" />,
        onClick: () => state(c, { favorite: !c.favorite }),
      },
      { separator: true },
      {
        // A Meta só aceita bloquear quem escreveu nas últimas 24 horas. Por QR Code, o bloqueio é só do Orvya.
        label: c.blocked ? 'Desbloquear' : 'Bloquear',
        icon: <Icon name="ban" />,
        hidden:
          !canEdit ||
          !connected ||
          !!c.isGroup ||
          (!c.blocked && !isQr(c) && !windowOpen(c.windowEndsAt, Date.now())),
        onClick: () => void block(c),
      },
      {
        label: 'Limpar conversa',
        icon: <Icon name="times-circle" />,
        hidden: !canErase || !c.lastMessageAt,
        onClick: () => void clear(c),
      },
      {
        label: 'Apagar conversa',
        icon: <Icon name="trash-alt" />,
        hidden: !canErase || c.blocked,
        onClick: () => void erase(c),
      },
    ];
  };

  return {
    items,
    editLists: setListing,
    dialog: listing && (
      <ListsModal
        conversation={listing}
        loading={action.isPending}
        onClose={() => setListing(null)}
        onSave={(tagIds) =>
          action.mutate(
            {
              id: listing.id,
              run: () => api.put<ConversationDetail>(`${base(listing)}/lists`, { tagIds }),
            },
            { onSuccess: () => setListing(null) },
          )
        }
      />
    ),
  };
}
