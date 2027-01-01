import { Link } from 'react-router-dom';
import { useCaptainFeature } from './api';
import { AssistantMark } from './brand';
import { CaptainButton } from './CaptainButton';
import { useOptionalCaptainAssistant } from './assistant/CaptainAssistant';
import type { ChatMention } from './chat/api';

/** Página do chat do Orvya IA (aberta pelo cabeçalho e pelo menu do celular). */
export const CAPTAIN_CHAT_PATH = '/app/captain';

/** O que chega preenchido na caixa do chat vindo de outra tela (no estado da navegação, fora da URL). */
export interface CaptainChatPrefill {
  mention?: ChatMention;
  skill?: string;
  text?: string;
}

/**
 * "Conversar no chat do Orvya IA" a partir de um item (processo, publicação…): abre o chat com o item já citado. O item vai
 * no estado da navegação, e não na URL, para nomes de partes não ficarem no endereço nem no histórico.
 */
export function CaptainChatLink({ prefill, children }: { prefill: CaptainChatPrefill; children: string }) {
  const feature = useCaptainFeature('copilot');
  const assistant = useOptionalCaptainAssistant();
  if (!feature.visible) return null;
  return (
    <CaptainButton asChild className="self-start">
      <Link
        to={CAPTAIN_CHAT_PATH}
        state={{ captain: prefill }}
        // Abre o assistente no modo escolhido pela pessoa (barra lateral, flutuante ou tela cheia), já com o item citado.
        onClick={(e) => {
          if (!assistant || e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          assistant.openCaptain({ prefill });
        }}
        className="no-underline"
      >
        <AssistantMark />
        {children}
      </Link>
    </CaptainButton>
  );
}
