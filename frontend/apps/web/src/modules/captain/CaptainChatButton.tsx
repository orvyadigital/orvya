import { Link, useLocation } from 'react-router-dom';
import { CircleIconButton } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { CaptainMark } from '@/modules/captain/icons';
import { useCaptainFeature } from './api';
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
export function CaptainChatLink({
  prefill,
  children,
  className,
}: {
  prefill: CaptainChatPrefill;
  children: string;
  className?: string;
}) {
  const feature = useCaptainFeature('copilot');
  const assistant = useOptionalCaptainAssistant();
  if (!feature.visible) return null;
  return (
    <Link
      to={CAPTAIN_CHAT_PATH}
      state={{ captain: prefill }}
      // Abre o assistente no modo escolhido pela pessoa (barra lateral, flutuante ou tela cheia), já com o item citado.
      onClick={(e) => {
        if (!assistant || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        assistant.openCaptain({ prefill });
      }}
      className={cn('captain-ask self-start', className)}
    >
      <CaptainMark />
      {children}
    </Link>
  );
}

/**
 * "Orvya IA" na barra superior (o nome era "Copilot" até 09/12/2026): botão só com a marca do Orvya IA, no mesmo desenho
 * do sino e do tema (`CircleIconButton`; antes, uma pílula azul-clara com o nome ao lado), que leva ao painel do
 * Orvya IA (conversas guardadas, @ para citar itens do escritório, / para as habilidades). O nome fica na dica e no
 * rótulo acessível. O rosto animado do Orvya IA fica no painel, não aqui: um canvas de WebGL por página inteira não se
 * paga num botão de 22 px. Some quando o Orvya IA não está disponível ou o chat está desligado no escritório.
 */
export function CaptainHeaderButton({ className }: { className?: string }) {
  const feature = useCaptainFeature('copilot');
  const { pathname } = useLocation();
  if (!feature.visible) return null;
  const here = pathname === CAPTAIN_CHAT_PATH || pathname.startsWith(`${CAPTAIN_CHAT_PATH}/`);
  return (
    <CircleIconButton asChild label="Orvya IA" className={className}>
      <Link to={CAPTAIN_CHAT_PATH} aria-current={here ? 'page' : undefined} className="no-underline">
        <CaptainMark size={22} />
      </Link>
    </CircleIconButton>
  );
}
