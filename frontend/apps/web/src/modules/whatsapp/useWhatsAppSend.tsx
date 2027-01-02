import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useToast } from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import type { MatterParty } from '@/modules/matters/types';
import type { MessageContext } from '@/modules/messages/api';
import {
  keys,
  startConversation,
  useWhatsAppSummary,
  type ConnectionLite,
  type Conversation,
  type MetaTemplate,
  type MetaTemplates,
  type Summary,
} from './api';
import { fillDraft } from './drafts';
import { windowOpen } from './format';
import { canSend } from './NewConversationPanel';
import { PickConversationModal } from './PickConversationModal';
import { TemplateModal } from './TemplateModal';

/** Modelo aprovado e os campos dele. */
interface Filled {
  template: MetaTemplate;
  values: Record<string, string>;
}

export interface WhatsAppTarget {
  /** Texto que fica na caixa da conversa; sem ele, só abre a conversa. */
  text?: string;
  /**
   * Nos números da API oficial, a pessoa escolhe o contato, e o texto sai pelo modelo que esta função escolhe e preenche.
   * `null`: nenhum aprovado serve, e o texto fica na caixa.
   */
  template?: (templates: MetaTemplate[]) => Filled | null;
  /** Como o aviso chama o texto: "O lembrete", "A cobrança". */
  subject?: string;
  /** Título da janela de escolha da conversa. */
  title: string;
  contactId?: string | null;
  contactName?: string | null;
  /** Sem contato, vale o cliente principal do processo. */
  matterId?: string | null;
  /** Sem contato nem processo, o que a janela diz a quem escolhe. */
  note?: string;
}

/** A conversa pronta ou, sem ela, o que a janela de escolha mostra. */
type Destination = { conversation: Conversation } | { note?: string; search?: string };

const official = (number: ConnectionLite | undefined) => !!number && number.mode !== 'QR';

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
    return { note: who || target.note, search: target.contactName?.trim() || undefined };

  const numbers = summary.connections.filter(canSend);
  const choose = { note: 'Escolha quem recebe a mensagem.', search: who.name || undefined };
  if (target.template && numbers.every(official)) return choose;
  const { items } = await api.get<{ items: Conversation[] }>('/whatsapp/conversations', {
    box: 'ANY',
    contactId: who.id,
  });
  const known = items.filter(
    (c) => !c.isGroup && !c.blocked && numbers.some((number) => number.id === c.connectionId),
  );
  const conversation = known.find((c) => c.lastMessageAt) ?? known[0];
  if (conversation)
    return target.template && official(numbers.find((number) => number.id === conversation.connectionId))
      ? choose
      : { conversation };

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
 * Com `template`, nos números da API oficial, ela sempre escolhe e confere o modelo antes de enviar.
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
  const [confirming, setConfirming] = useState<
    ({ conversation: Conversation; target: WhatsAppTarget } & Filled) | null
  >(null);
  const connected =
    !perms.readOnly && perms.can('records.create') && summary?.connections.some(canSend) ? summary : null;

  const numberOf = (conversation: Conversation) =>
    connected?.connections.find((c) => c.id === conversation.connectionId);

  const open = (
    conversation: Conversation,
    { text, subject = 'O texto' }: WhatsAppTarget,
    why = 'Esta conversa só aceita um modelo agora.',
  ) => {
    void qc.invalidateQueries({ queryKey: keys.lists });
    if (text) fillDraft(conversation.id, text);
    setPicking(null);
    navigate(`/app/crm/conversas/${conversation.id}`);
    // Fora do prazo da Meta a caixa não aparece: o texto espera a resposta do cliente ao modelo.
    if (text && numberOf(conversation)?.mode !== 'QR' && !windowOpen(conversation.windowEndsAt))
      toast.info(`${why} ${subject} aparece na caixa quando o cliente responder.`);
  };
  const prepare = useMutation({
    mutationFn: async ({ conversation, target }: { conversation: Conversation; target: WhatsAppTarget }) => {
      const read = async (refresh?: 1) => {
        const path = `/whatsapp/connections/${conversation.connectionId}/templates`;
        const data = await api.get<MetaTemplates>(path, { refresh });
        qc.setQueryData(keys.templates(conversation.connectionId), data);
        return target.template?.(data.items) ?? null;
      };
      // A aprovação pode ter saído há pouco: sem modelo na lista guardada, a situação é lida de novo na Meta.
      return (await read()) ?? (await read(1));
    },
    onSuccess: (filled, { conversation, target }) =>
      filled
        ? setConfirming({ conversation, target, ...filled })
        : open(conversation, target, 'A Meta ainda não aprovou um modelo para esta mensagem.'),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const pick = (conversation: Conversation, target: WhatsAppTarget) =>
    target.template && official(numberOf(conversation))
      ? prepare.mutate({ conversation, target })
      : open(conversation, target);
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
    dialog: confirming ? (
      <TemplateModal
        conversation={confirming.conversation}
        template={confirming.template}
        initial={confirming.values}
        title={confirming.target.title}
        description={`Para ${[
          confirming.conversation.name,
          confirming.conversation.phone !== confirming.conversation.name && confirming.conversation.phone,
        ]
          .filter(Boolean)
          .join(' · ')}. Cada envio de modelo é cobrado pela Meta no cartão do escritório.`}
        onBack={() => setConfirming(null)}
        onSent={() => {
          const { id } = confirming.conversation;
          setConfirming(null);
          setPicking(null);
          void qc.invalidateQueries({ queryKey: keys.lists });
          navigate(`/app/crm/conversas/${id}`);
        }}
      />
    ) : (
      picking &&
      connected && (
        <PickConversationModal
          title={picking.target.title}
          note={picking.note}
          search={picking.search}
          summary={connected}
          onClose={() => setPicking(null)}
          busy={prepare.isPending}
          onPick={(conversation) => pick(conversation, picking.target)}
        />
      )
    ),
  };
}
