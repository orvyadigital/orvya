import { Link } from 'react-router-dom';
import { IconButton } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { useCaptainFeature, useCaptainStatus } from './api';
import { useOptionalCaptainAssistant } from './assistant/CaptainAssistant';
import { CAPTAIN_CHAT_PATH } from './CaptainChatButton';
import { AssistantMark, useAssistantBrand } from './brand';

/** O saldo também muda fora desta aba (triagem automática, outras pessoas do escritório): conferido a cada 5 minutos. */
const REFRESH_MS = 5 * 60_000;

/**
 * Botão do Orvya IA, do Claude ou do ChatGPT no cabeçalho principal, ao lado da pesquisa: só a marca, no mesmo botão do "+"
 * (01/01/2027, pedido do dono; antes, numa pílula com borda). No hover, a marca do Orvya IA se mexe, e a do Claude e a do
 * ChatGPT só ampliam de leve (`.captain-launcher`).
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
  const credit = state && (state === 'blocked' ? 'créditos do mês esgotados' : 'créditos do mês acabando');
  return (
    <IconButton
      asChild
      label={name}
      aria-label={credit ? `${name}, ${credit}` : name}
      className="captain-launcher relative"
    >
      <Link
        to={CAPTAIN_CHAT_PATH}
        className="no-underline"
        onClick={(e) => {
          if (!assistant || e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          // Sempre na barra lateral e na largura padrão, qualquer que seja o último modo; o pedido vazio também sai das
          // listas de conversas e de habilidades.
          assistant.openCaptain({ chat: null, prefill: {}, mode: 'side', resetWidth: true });
        }}
      >
        <AssistantMark size={18} />
        {state && (
          <span
            aria-hidden
            data-slot="credits-dot"
            className={cn(
              'pointer-events-none absolute top-0 right-0 size-2 rounded-full ring-2 ring-background',
              state === 'blocked' ? 'bg-destructive' : 'bg-warning',
            )}
          />
        )}
      </Link>
    </IconButton>
  );
}
