import { windowOpen } from '@orvya/shared/whatsapp';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Href } from 'expo-router';
import { useState } from 'react';
import { useToast } from '@/components/Toast';
import type { MessageContext } from '@/features/mensagens/types';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { ApiError } from '@/lib/errors';
import { openHref } from '@/lib/links';
import { keys, startConversation, useWhatsAppSummary } from './api';
import { fillDraft } from './drafts';
import { canSend } from './labels';
import { PickConversationSheet, type Picking } from './PickConversationSheet';
import type { Conversation, Summary } from './types';

export interface WhatsAppTarget {
  /** Texto que fica na caixa da conversa; sem ele, só abre a conversa. */
  text?: string;
  /** Como o aviso chama o texto: "O lembrete", "A cobrança". */
  subject?: string;
  /** Título da folha de escolha da conversa. */
  title: string;
  contactId?: string | null;
  contactName?: string | null;
  /** Sem contato, vale o cliente principal do processo. */
  matterId?: string | null;
  /** Sem contato nem processo, o que a folha diz a quem escolhe. */
  note?: string;
}

/** A conversa pronta ou, sem ela, o que a folha de escolha mostra. */
type Destination = { conversation: Conversation } | { note?: string; search?: string };

interface Party {
  contactId: string;
  contactName: string;
  isClient: boolean;
  isMainClient: boolean;
}

/** Quem recebe e como a folha chama essa pessoa; em texto, por que não dá para saber. */
async function person({ contactId, contactName, matterId }: WhatsAppTarget) {
  if (contactId) return { id: contactId, name: contactName ?? '', called: contactName || 'O contato' };
  if (!matterId) return '';
  const { parties } = await api.get<{ parties: Party[] }>(`/matters/${matterId}`);
  const client = parties.find((party) => party.isMainClient) ?? parties.find((party) => party.isClient);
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
    return { note: who || target.note, search: target.contactName?.trim() || undefined };

  const numbers = summary.connections.filter(canSend);
  const { items } = await api.get<{ items: Conversation[] }>('/whatsapp/conversations', {
    box: 'ANY',
    contactId: who.id,
  });
  const known = items.filter(
    (one) => !one.isGroup && !one.blocked && numbers.some(({ id }) => id === one.connectionId),
  );
  const conversation = known.find(({ lastMessageAt }) => lastMessageAt) ?? known[0];
  if (conversation) return { conversation };

  const { phones } = await api.get<MessageContext>('/messages/context', { contactId: who.id });
  const phone = (phones.find(({ type }) => type === 'WHATSAPP') ?? phones[0])?.number;
  if (!phone) return { note: `${who.called} não tem celular com DDD no cadastro. Escolha a conversa.` };
  // Com mais de um número no escritório, a pessoa diz por qual deles a conversa começa.
  if (numbers.length > 1)
    return {
      note: `${who.called} ainda não tem conversa. Escolha o número do escritório e o contato.`,
      search: who.name,
    };
  try {
    return {
      conversation: await startConversation({ connectionId: numbers[0].id, phone, contactId: who.id }),
    };
  } catch (error) {
    const problem = error instanceof ApiError ? error.fieldErrors.phone : undefined;
    if (problem) return { note: `${who.name || 'O contato'}: ${problem} Escolha a conversa.` };
    throw error;
  }
}

/**
 * Leva um texto à conversa do WhatsApp do escritório a partir de qualquer tela: acha ou começa a conversa do contato (ou do
 * cliente do processo) e deixa o texto na caixa, sem enviar. Quando não dá para saber a conversa, a pessoa escolhe.
 *
 * Renderize `sheet` na tela: é a folha de escolha.
 */
export function useWhatsAppSend() {
  const client = useQueryClient();
  const toast = useToast();
  const perms = usePerms();
  const { data: summary } = useWhatsAppSummary();
  const [picking, setPicking] = useState<(Picking & { target: WhatsAppTarget }) | null>(null);
  const connected =
    !perms.readOnly && perms.can('records.create') && summary?.connections.some(canSend) ? summary : null;

  const open = (conversation: Conversation, { text, subject = 'O texto' }: WhatsAppTarget) => {
    void client.invalidateQueries({ queryKey: keys.lists });
    if (text) fillDraft(conversation.id, text);
    setPicking(null);
    openHref(`/conversas/${conversation.id}` as Href);
    const number = connected?.connections.find(({ id }) => id === conversation.connectionId);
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
      'conversation' in found
        ? open(found.conversation, target)
        : setPicking({ target, title: target.title, ...found }),
    onError: (error, { target }) => {
      toast.error(error);
      setPicking({ target, title: target.title });
    },
  });

  return {
    /** Há número conectado e a pessoa pode escrever. */
    available: !!connected,
    /** Procurando a conversa. */
    pending: find.isPending,
    send: (target: WhatsAppTarget) => {
      if (connected && !find.isPending) find.mutate({ target, current: connected });
    },
    sheet: connected && (
      <PickConversationSheet
        picking={picking}
        summary={connected}
        onClose={() => setPicking(null)}
        onPick={(conversation) => picking && open(conversation, picking.target)}
      />
    ),
  };
}
