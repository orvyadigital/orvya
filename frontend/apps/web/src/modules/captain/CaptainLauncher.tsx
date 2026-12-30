import { Link } from 'react-router-dom';
import { useCaptainFeature, useCaptainStatus } from './api';
import { useOptionalCaptainAssistant } from './assistant/CaptainAssistant';
import { CAPTAIN_CHAT_PATH } from './CaptainChatButton';
import { CaptainMark } from './icons';

/** O saldo também muda fora desta aba (triagem automática, outras pessoas do escritório): conferido a cada 5 minutos. */
const REFRESH_MS = 5 * 60_000;

/**
 * Botão do Orvya IA no cabeçalho principal, ao lado da pesquisa, como o do HubSpot (30/12/2026, pedido do dono; antes, com
 * o saldo de créditos do mês): uma pílula só com a marca, que se abre com o nome no hover, enquanto o azul da borda e a
 * marca giram (`.captain-launcher`). Quando os créditos do mês estão acabando ou acabaram, um ponto no canto avisa; o
 * saldo aparece no chat. O clique abre um novo chat sempre na barra lateral, na largura padrão. Só aparece para quem usa o
 * chat do Orvya IA.
 */
export function CaptainLauncher() {
  const { data: status } = useCaptainStatus(true, REFRESH_MS);
  const chat = useCaptainFeature('copilot');
  const assistant = useOptionalCaptainAssistant();
  const credits = status?.credits;
  if (!chat.visible || !status?.available || !(status.canUse || credits?.blocked)) return null;
  const state = credits?.blocked ? 'blocked' : credits?.low ? 'low' : undefined;
  return (
    <Link
      to={CAPTAIN_CHAT_PATH}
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
        <CaptainMark size={18} />
      </span>
      {/* O nome fica no nome acessível mesmo com a pílula fechada. */}
      <span className="captain-launcher-label">
        <span>Orvya IA</span>
      </span>
      {state && (
        <span className="sr-only">
          {state === 'blocked' ? ', créditos do mês esgotados' : ', créditos do mês acabando'}
        </span>
      )}
    </Link>
  );
}
