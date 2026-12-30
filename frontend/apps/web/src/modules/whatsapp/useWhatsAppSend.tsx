import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import type { MatterParty } from '@/modules/matters/types';
import type { MessageContext } from '@/modules/messages/api';
import { keys, useWhatsAppSummary, type Conversation, type Summary } from './api';
import { fillDraft } from './drafts';
import { windowOpen } from './format';
import { canSend, startConversation } from './NewConversationPanel';
import { PickConversationModal } from './PickConversationModal';

export interface WhatsAppTarget {
  /** Texto que fica na caixa da conversa; sem ele, só abre a conversa. */
  text?: string;
  /** Como o aviso chama o texto: "O lembrete", "A cobrança". */
  subject?: string;
  /** Título da janela de escolha da conversa. */
  title: string;
  contactId?: string | null;
  contactName?: string | null;
  /** Sem contato, vale o cliente principal do processo. */
  matterId?: string | null;
}

/** A conversa pronta ou, sem ela, o que a janela de escolha mostra. */
type Destination = { conversation: Conversation } | { note?: string; search?: string };

/** Quem recebe e como a nota da janela chama essa pessoa. */
async function person(
  target: WhatsAppTarget,
): Promise<{ id: string; name: string; called: string } | string> {
  if (target.contactId) {
    const name = target.contactName || 'O contato';
    return { id: target.contactId, name: target.contactName ?? '', called: name };
  }
  if (!target.matterId) return '';
  const { parties } = await api.get<{ parties: MatterParty[] }>(`/matters/${target.matterId}`);
  const client = parties.find((p) => p.isMainClient) ?? parties.find((p) => p.isClient);
  if (!client) return 'O processo não tem cliente marcado. Escolha a conversa.';
  return {
    id: client.contactId,
    name: client.contactName,
    called: `${client.contactName}, cliente do processo,`,
  };
}

async function findConversation(target: WhatsAppTarget, summary: Summary): Promise<Destination> {
  const who = await person(target);
  if (typeof who === 'string')
    return { note: who || undefined, search: target.contactName?.trim() || undefined };

  const numbers = summary.connections.filter(canSend);
  const { items } = await api.get<{ items: Conversation[] }>('/whatsapp/conversations', {
    box: 'ANY',
    contactId: who.id,
  });
  const known = items.filter(
    (c) => !c.isGroup && !c.blocked && numbers.some((number) => number.id === c.connectionId),
  );
  const conversation = known.find((c) => c.lastMessageAt) ?? known[0];
  if (conversation) return { conversation };

  const { phones } = await api.get<MessageContext>('/messages/context', { contactId: who.id });
  const phone = (phones.find((p) => p.type === 'WHATSAPP') ?? phones[0])?.number;
  if (!phone) return { note: `${who.called} não tem celular com DDD no cadastro. Escolha a conversa.` };
  // Com mais de um número no escritório, a pessoa diz por qual deles a conversa começa.
  if (numbers.length > 1)
    return {
      note: `${who.called} ainda não tem conversa. Escolha o número do escritório e o contato.`,
      search: who.name,
    };
  try {
    return {
      conversation: await startConversation({ connectionId: numbers[0]!.id, phone, contactId: who.id }),
    };
  } catch (e) {
    const problem = e instanceof ApiError ? e.fieldErrors.phone : undefined;
    if (problem) return { note: `${who.name || 'O contato'}: ${problem} Escolha a conversa.` };
    throw e;
  }
}

export interface WhatsAppSend {
  /** Há número conectado e a pessoa pode escrever. */
  available: boolean;
  /** Procurando a conversa ou ainda sem saber se há número. */
  pending: boolean;
  /** `otherwise`: o que fazer sem número conectado (em geral, abrir a página do próprio WhatsApp). */
  send: (target: WhatsAppTarget, otherwise?: () => void) => void;
  /** Janela de escolha da conversa: quem usa o hook a coloca na tela. */
  dialog: ReactNode;
}

/**
 * Leva um texto à conversa do WhatsApp do escritório a partir de qualquer tela: acha ou começa a conversa do contato (ou
 * do cliente do processo) e deixa o texto na caixa, sem enviar. Quando não dá para saber a conversa, a pessoa escolhe.
 */
export function useWhatsAppSend(): WhatsAppSend {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const perms = usePerms();
  const { data: summary, isLoading } = useWhatsAppSummary();
  const [picking, setPicking] = useState<{ target: WhatsAppTarget; note?: string; search?: string } | null>(
    null,
  );
  const connected =
    !perms.readOnly && perms.can('records.create') && summary?.connections.some(canSend) ? summary : null;

  const open = (conversation: Conversation, { text, subject = 'O texto' }: WhatsAppTarget) => {
    void qc.invalidateQueries({ queryKey: keys.lists });
    if (text) fillDraft(conversation.id, text);
    setPicking(null);
    navigate(`/app/crm/conversas/${conversation.id}`);
    const number = connected?.connections.find((c) => c.id === conversation.connectionId);
    // Fora do prazo da Meta a caixa não aparece: o texto espera a resposta do cliente ao modelo.
    if (text && number?.mode !== 'QR' && !windowOpen(conversation.windowEndsAt))
      toast.info(
        `Esta conversa só aceita um modelo agora. ${subject} aparece na caixa quando o cliente responder.`,
      );
  };
  const find = useMutation({
    mutationFn: ({ target, current }: { target: WhatsAppTarget; current: Summary }) =>
      findConversation(target, current),
    onSuccess: (found, { target }) =>
      'conversation' in found ? open(found.conversation, target) : setPicking({ target, ...found }),
    onError: (e, { target }) => {
      toast.error(errorMessage(e));
      setPicking({ target });
    },
  });

  return {
    available: !!connected,
    pending: isLoading || find.isPending,
    send: (target, otherwise) => (connected ? find.mutate({ target, current: connected }) : otherwise?.()),
    dialog: picking && connected && (
      <PickConversationModal
        title={picking.target.title}
        note={picking.note}
        search={picking.search}
        summary={connected}
        onClose={() => setPicking(null)}
        onPick={(conversation) => open(conversation, picking.target)}
      />
    ),
  };
}
