import { cn } from '@orvya/ui/lib/utils';
import type { ComponentProps } from 'react';
import { useAssistantEngine, useOfficeClaude, type AssistantEngine } from './api';
import { ChatgptIcon } from './chatgpt/ChatgptIcon';
import { ClaudeIcon } from './claude/ClaudeIcon';
import { OrvyaIA } from './OrvyaIA';

export type { AssistantEngine };

export const ENGINE_NAME: Record<AssistantEngine, string> = { orvya: 'Orvya IA', chatgpt: 'ChatGPT' };

/** Quem escreveu uma resposta guardada, pelo modelo que ela registrou (a mesma regra de `ChatgptLlm::engineOf`, no servidor). */
export const engineOf = (model: string | null | undefined): AssistantEngine =>
  model && !model.startsWith('claude') ? 'chatgpt' : 'orvya';

/** O nome do Orvya IA nas telas: com a conta do Claude do escritório conectada, Claude. */
export const useIaName = () => (useOfficeClaude() ? 'Claude' : ENGINE_NAME.orvya);

/** Os nomes de quem pode ter respondido, como aparecem na tela. */
export function useEngineNames(): Record<AssistantEngine, string> {
  return { ...ENGINE_NAME, orvya: useIaName() };
}

/** Quem responde agora para quem está no app; antes de saber, o Orvya IA. */
export function useAssistantBrand(): { engine: AssistantEngine; name: string } {
  const engine = useAssistantEngine();
  return { engine, name: useEngineNames()[engine] };
}

/**
 * Marca de quem responde: o logo do Orvya IA, com o movimento dele, o do Claude, quando a conta do escritório está
 * conectada, ou o do ChatGPT. Os dois últimos ficam parados. `engine` fixa a marca de uma resposta já escrita; sem ele,
 * vale quem responde agora. O que é do escritório usa `engine="orvya"`, que o ChatGPT da pessoa não troca.
 */
export function AssistantLogo({
  engine,
  ...props
}: ComponentProps<typeof OrvyaIA> & { engine?: AssistantEngine }) {
  const current = useAssistantEngine();
  const claude = useOfficeClaude();
  const names = useEngineNames();
  const chatgpt = (engine ?? current) === 'chatgpt';
  if (!chatgpt && !claude) return <OrvyaIA {...props} />;
  const Icon = chatgpt ? ChatgptIcon : ClaudeIcon;
  if (!props.forma || props.forma === 'simbolo')
    return <Icon size={props.tamanho} className={props.className} />;
  return (
    <span className={cn('inline-flex items-center gap-2 text-base font-medium', props.className)}>
      <Icon size={20} />
      {names[chatgpt ? 'chatgpt' : 'orvya']}
    </span>
  );
}

/** A marca parada ao lado do nome escrito ou num botão com rótulo. */
export const AssistantMark = ({ size = 16, engine }: { size?: number; engine?: AssistantEngine }) => (
  <AssistantLogo engine={engine} tamanho={size} rotulo="" />
);
