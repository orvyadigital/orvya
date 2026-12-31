import { Link } from 'react-router-dom';
import { useCaptainFeature, useCaptainStatus } from './api';
import { useOptionalCaptainAssistant } from './assistant/CaptainAssistant';
import { CAPTAIN_CHAT_PATH } from './CaptainChatButton';
import { AssistantMark, useAssistantBrand } from './brand';

/** O saldo também muda fora desta aba (triagem automática, outras pessoas do escritório): conferido a cada 5 minutos. */
const REFRESH_MS = 5 * 60_000;

/**
 * Botão do Orvya IA no cabeçalho principal, ao lado da pesquisa, como o do HubSpot (30/12/2026, pedido do dono; antes, com
 * o saldo de créditos do mês): uma pílula de tamanho fixo só com a marca, que se mexe no hover (`.captain-launcher`);
 * a do Claude e a do ChatGPT só ampliam de leve.
 * Quando os créditos do mês estão acabando ou acabaram, um ponto no canto avisa; o saldo aparece no chat. O clique abre um
 * novo chat sempre na barra lateral, na largura padrão. Só aparece para quem usa o chat do Orvya IA.
 */
export function CaptainLauncher() {
  const { data: status } = useCaptainStatus(true, REFRESH_MS);
  const chat = useCaptainFeature('copilot');
  const assistant = useOptionalCaptainAssistant();
  const { name } = useAssistantBrand();
  const credits = status?.credits;
  if (!chat.visible || !status?.available || !(status.canUse || credits?.blocked)) return null;
  const state = credits?.blocked ? 'blocked' : credits?.low ? 'low' : undefined;
  return (
    <Link
      to={CAPTAIN_CHAT_PATH}
      title={name}
      data-state={state}
      className="captain-ask captain-launcher"
      onClick={(e) => {
        if (!assistant || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        // Sempre na barra lateral e na largura padrão, qualquer que seja o último modo; o pedido vazio também sai das
        // listas de conversas e de habilidades.
        assistant.openCaptain({ chat: null, prefill: {}, mode: 'side', resetWidth: true });
      }}
    >
      <span className="captain-launcher-mark">
        <AssistantMark size={18} />
      </span>
      <span className="sr-only">{name}</span>
      {state && (
        <span className="sr-only">
          {state === 'blocked' ? ', créditos do mês esgotados' : ', créditos do mês acabando'}
        </span>
      )}
    </Link>
  );
}
