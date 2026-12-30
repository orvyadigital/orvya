import { router, type Href } from 'expo-router';
import type { MenuContent } from '@/components/Menu';
import { MenuGroup, MenuRow } from '@/components/Row';
import { TYPE_ICON } from '@/features/atividades/rules';
import { date, money, plural, relative } from '@/lib/format';
import { whenOf, type ContactPeek, type OpenCharge } from './overview';

const go = (href: string) => () => router.push(href as Href);

/** Rodapé do bloco: quantos ficaram de fora e quantos já venceram. */
const footerOf = ({ total, items }: { total: number; items: unknown[] }, late?: string | false) =>
  [total > items.length && `Mostrando ${items.length} de ${total.toLocaleString('pt-BR')}.`, late]
    .filter(Boolean)
    .join(' ') || undefined;

/** O que está em aberto com o contato, um bloco por assunto. O que não tem nada não aparece. */
export function OpenItems({
  peek: { charges, activities, signatures, whatsapp },
  hideChat,
  chargeMenu,
}: {
  peek: ContactPeek;
  /** Já dentro da conversa. */
  hideChat?: boolean;
  /** O que mais dá para fazer com a cobrança, além de abrir. */
  chargeMenu?: (charge: OpenCharge) => MenuContent | undefined;
}) {
  return (
    <>
      {whatsapp && !hideChat && (
        <MenuGroup title="WhatsApp">
          <MenuRow
            icon="whatsapp"
            label={`${whatsapp.lastDirection === 'OUT' ? 'Escritório: ' : ''}${whatsapp.lastPreview ?? 'Abrir a conversa'}`}
            description={[
              relative(whatsapp.lastMessageAt),
              whatsapp.unread > 0 && plural(whatsapp.unread, 'não lida', 'não lidas'),
            ]
              .filter(Boolean)
              .join(' · ')}
            last
            onPress={go(`/conversas/${whatsapp.id}`)}
          />
        </MenuGroup>
      )}
      {!!activities?.total && (
        <MenuGroup
          title="Atividades em aberto"
          footer={footerOf(
            activities,
            activities.overdue > 0 && `${plural(activities.overdue, 'atrasada', 'atrasadas')}.`,
          )}
        >
          {activities.items.map((activity, index, all) => (
            <MenuRow
              key={activity.id}
              icon={TYPE_ICON[activity.type]}
              label={activity.title}
              description={[
                activity.overdue ? `Atrasada, ${whenOf(activity)}` : whenOf(activity),
                activity.responsibleName,
              ]
                .filter(Boolean)
                .join(' · ')}
              last={index === all.length - 1}
              onPress={go(`/atividades/${activity.id}`)}
            />
          ))}
        </MenuGroup>
      )}
      {!!charges?.total && (
        <MenuGroup
          title="Cobranças em aberto"
          footer={footerOf(charges, charges.total > 1 && `Total em aberto: ${money(charges.value)}.`)}
        >
          {charges.items.map((charge, index, all) => (
            <MenuRow
              key={charge.id}
              icon="receipt"
              label={charge.description}
              description={`${charge.overdue ? 'Venceu' : 'Vence'} em ${date(charge.dueDate)}`}
              value={money(charge.value)}
              last={index === all.length - 1}
              menu={chargeMenu?.(charge)}
              onPress={go(`/financeiro/lancamentos/${charge.id}`)}
            />
          ))}
        </MenuGroup>
      )}
      {!!signatures?.total && (
        <MenuGroup title="Assinaturas em curso" footer={footerOf(signatures)}>
          {signatures.items.map((envelope, index, all) => (
            <MenuRow
              key={envelope.id}
              icon="signature"
              label={envelope.subject}
              description={[
                envelope.waitingFor ? `Aguardando ${envelope.waitingFor}` : envelope.statusLabel,
                envelope.expiresAt && `expira em ${date(envelope.expiresAt)}`,
              ]
                .filter(Boolean)
                .join(' · ')}
              last={index === all.length - 1}
              onPress={go(`/assinaturas/${envelope.id}`)}
            />
          ))}
        </MenuGroup>
      )}
    </>
  );
}
