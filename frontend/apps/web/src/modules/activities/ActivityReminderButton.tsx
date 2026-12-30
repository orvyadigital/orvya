import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Icon, IconButton, useToast } from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import type { MatterParty } from '@/modules/matters/types';
import type { MessageContext } from '@/modules/messages/api';
import { keys, useWhatsAppSummary, type Conversation, type Summary } from '@/modules/whatsapp/api';
import { fillDraft } from '@/modules/whatsapp/drafts';
import { windowOpen } from '@/modules/whatsapp/format';
import { canSend, startConversation } from '@/modules/whatsapp/NewConversationPanel';
import { PickConversationModal } from '@/modules/whatsapp/PickConversationModal';
import type { ActivityDetail } from './api';
import { activityReminderMessage, activityReminderUrl } from './reminder';

/** A conversa pronta ou, sem ela, o que a janela de escolha mostra. */
type Destination = { conversation: Conversation } | { note?: string; search?: string };

/** A conversa do cliente principal do processo. Só abre: quem envia é a pessoa. */
async function clientConversation(matterId: string | undefined, summary: Summary): Promise<Destination> {
  if (!matterId) return {};
  const { parties } = await api.get<{ parties: MatterParty[] }>(`/matters/${matterId}`);
  const client = parties.find((p) => p.isMainClient) ?? parties.find((p) => p.isClient);
  if (!client) return { note: 'O processo não tem cliente marcado. Escolha a conversa.' };

  const numbers = summary.connections.filter(canSend);
  const { items } = await api.get<{ items: Conversation[] }>('/whatsapp/conversations', {
    box: 'ANY',
    contactId: client.contactId,
  });
  const known = items.filter(
    (c) => !c.isGroup && !c.blocked && numbers.some((number) => number.id === c.connectionId),
  );
  const conversation = known.find((c) => c.lastMessageAt) ?? known[0];
  if (conversation) return { conversation };

  const { phones } = await api.get<MessageContext>('/messages/context', { contactId: client.contactId });
  const phone = (phones.find((p) => p.type === 'WHATSAPP') ?? phones[0])?.number;
  if (!phone)
    return {
      note: `${client.contactName}, cliente do processo, não tem celular com DDD no cadastro. Escolha a conversa.`,
    };
  // Com mais de um número no escritório, a pessoa diz por qual deles a conversa começa.
  if (numbers.length > 1)
    return {
      note: `${client.contactName}, cliente do processo, ainda não tem conversa. Escolha o número do escritório e o contato.`,
      search: client.contactName,
    };
  try {
    return {
      conversation: await startConversation({
        connectionId: numbers[0]!.id,
        phone,
        contactId: client.contactId,
      }),
    };
  } catch (e) {
    const problem = e instanceof ApiError ? e.fieldErrors.phone : undefined;
    if (problem) return { note: `${client.contactName}: ${problem} Escolha a conversa.` };
    throw e;
  }
}

/**
 * Lembrete pelo WhatsApp do escritório (29/12/2026, pedido do dono): abre a conversa do cliente do processo com o texto na
 * caixa, sem enviar, ou deixa escolher a conversa. Sem número conectado, abre a página do próprio WhatsApp.
 * Ícone pequeno no alto à direita do título do modal (24/12/2026, pedido do dono): cinza escuro, num círculo de 18 px
 * em cinza claro, com uma camada invisível que aumenta a área de clique.
 */
export function ActivityReminderButton({ activity }: { activity: ActivityDetail }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const perms = usePerms();
  const { data: summary, isLoading } = useWhatsAppSummary();
  const [picking, setPicking] = useState<{ note?: string; search?: string } | null>(null);
  const connected =
    !perms.readOnly && perms.can('records.create') && summary?.connections.some(canSend) ? summary : null;

  const open = (conversation: Conversation) => {
    void qc.invalidateQueries({ queryKey: keys.lists });
    fillDraft(conversation.id, activityReminderMessage(activity));
    setPicking(null);
    navigate(`/app/crm/conversas/${conversation.id}`);
    const number = connected?.connections.find((c) => c.id === conversation.connectionId);
    // Fora do prazo da Meta a caixa não aparece: o texto espera a resposta do cliente ao modelo.
    if (number?.mode !== 'QR' && !windowOpen(conversation.windowEndsAt))
      toast.info(
        'Esta conversa só aceita um modelo agora. O lembrete aparece na caixa quando o cliente responder.',
      );
  };
  const find = useMutation({
    mutationFn: (current: Summary) => clientConversation(activity.matter?.id, current),
    onSuccess: (found) => ('conversation' in found ? open(found.conversation) : setPicking(found)),
    onError: (e) => {
      toast.error(errorMessage(e));
      setPicking({});
    },
  });

  return (
    <>
      <IconButton
        label="Lembrar pelo WhatsApp"
        disabled={isLoading || find.isPending}
        aria-busy={find.isPending || undefined}
        className="no-fill relative size-4.5! min-w-0 rounded-full! border-0 bg-[color-mix(in_srgb,var(--foreground)_10%,var(--background))]! p-0 text-secondary-foreground! after:absolute after:-inset-1 after:content-[''] hover:opacity-85 pointer-coarse:after:-inset-2.5 [&_:is(svg,[data-symbol])]:size-3!"
        onClick={() =>
          connected
            ? find.mutate(connected)
            : window.open(activityReminderUrl(activity), '_blank', 'noopener,noreferrer')
        }
      >
        <Icon name="whatsapp" />
      </IconButton>
      {picking && connected && (
        <PickConversationModal
          title="Enviar lembrete"
          {...picking}
          summary={connected}
          onClose={() => setPicking(null)}
          onPick={open}
        />
      )}
    </>
  );
}
