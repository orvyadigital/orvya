import { useState } from 'react';
import { Icon, IconButton } from '@orvya/ui';
import { AssistantLogo, useIaName } from '@/modules/captain/brand';
import { useOptionalCaptainAssistant } from '@/modules/captain/assistant/CaptainAssistant';
import type { ConversationDetail, Summary } from './api';
import { ContactPanel } from './ContactPanel';
import { GroupPanel } from './GroupPanel';

/** À direita da conversa: quem está do outro lado e, com o Orvya IA ligado, o que pedir a ele sobre ela. */
export function DetailsPanel({
  conversation: c,
  summary,
  title,
  onOpen,
  onClose,
}: {
  conversation: ConversationDetail;
  summary: Summary;
  title: string;
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const ia = useIaName();
  const assistant = useOptionalCaptainAssistant();
  const [tab, setTab] = useState<'details' | 'ia'>('details');
  // Em segredo de justiça, a conversa não vai para a IA.
  const withIa = !!assistant?.available && summary.ai && !c.secrecy;
  const current = withIa ? tab : 'details';
  const aiMode = summary.connections.find((x) => x.id === c.connectionId)?.aiMode ?? 'OFF';
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="wa-bar">
        {withIa ? (
          <div role="tablist" aria-label="Painel da conversa" className="wa-tabs">
            <button
              type="button"
              role="tab"
              aria-selected={current === 'details'}
              onClick={() => setTab('details')}
            >
              Detalhes
            </button>
            <button type="button" role="tab" aria-selected={current === 'ia'} onClick={() => setTab('ia')}>
              {ia}
            </button>
          </div>
        ) : (
          <h2 className="wa-title">{title}</h2>
        )}
        <IconButton
          label={`Fechar ${title.toLowerCase()}`}
          variant="ghost"
          className="no-fill wa-tool"
          onClick={onClose}
        >
          <Icon name="times" />
        </IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {current === 'ia' ? (
          <div className="flex flex-col gap-2 p-4">
            <div className="flex flex-col items-center gap-2 py-4 text-center">
              <AssistantLogo tamanho={32} estado="parado" rotulo="" />
              <p className="m-0 text-sm text-muted-foreground">
                Peça ao {ia} algo sobre esta conversa. Nada é enviado ao cliente.
              </p>
            </div>
            {ASKS.map(([label, send]) => (
              <button
                key={label}
                type="button"
                className="wa-ask"
                onClick={() => assistant?.openCaptain({ mode: 'side', chat: null, send })}
              >
                {label}
                <Icon name="angle-right" aria-hidden />
              </button>
            ))}
          </div>
        ) : c.isGroup ? (
          <GroupPanel conversation={c} onOpen={onOpen} />
        ) : (
          <ContactPanel conversation={c} aiMode={aiMode} />
        )}
      </div>
    </div>
  );
}

/** O pedido não repete o nome da conversa, que pode ser o do perfil: a página aberta já diz qual é. */
const ASKS: [label: string, send: string][] = [
  [
    'Resumir a conversa',
    'Resuma esta conversa do WhatsApp: o que foi pedido, o que já foi respondido e o que está pendente.',
  ],
  [
    'Sugerir uma resposta',
    'Sugira uma resposta para a última mensagem desta conversa do WhatsApp. Não envie.',
  ],
  [
    'Próximos passos',
    'Quais são os próximos passos desta conversa do WhatsApp? Aponte prazos e tarefas que valem a pena criar.',
  ],
];
