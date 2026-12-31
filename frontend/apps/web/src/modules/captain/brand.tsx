import { cn } from '@orvya/ui/lib/utils';
import type { ComponentProps } from 'react';
import { useAssistantEngine, type AssistantEngine } from './api';
import { ChatgptIcon } from './chatgpt/ChatgptIcon';
import { OrvyaIA } from './OrvyaIA';

export type { AssistantEngine };

export const ENGINE_NAME: Record<AssistantEngine, string> = { orvya: 'Orvya IA', chatgpt: 'ChatGPT' };

/** Quem escreveu uma resposta guardada, pelo modelo que ela registrou (a mesma regra de `ChatgptLlm::engineOf`, no servidor). */
export const engineOf = (model: string | null | undefined): AssistantEngine =>
  model && !model.startsWith('claude') ? 'chatgpt' : 'orvya';

/** Quem responde agora para quem está no app; antes de saber, o Orvya IA. */
export function useAssistantBrand(): { engine: AssistantEngine; name: string } {
  const engine = useAssistantEngine();
  return { engine, name: ENGINE_NAME[engine] };
}

/**
 * Marca de quem responde: o logo do Orvya IA, com o movimento dele, ou o do ChatGPT, sempre parado. `engine` fixa a marca de
 * uma resposta já escrita; sem ele, vale quem responde agora. O que é do escritório (configurações, base de conhecimento,
 * triagem automática) usa o `OrvyaIA` direto.
 */
export function AssistantLogo({ engine, ...props }: LogoProps & { engine?: AssistantEngine }) {
  return engine ? <EngineLogo engine={engine} {...props} /> : <CurrentLogo {...props} />;
}

type LogoProps = ComponentProps<typeof OrvyaIA>;
const CurrentLogo = (props: LogoProps) => <EngineLogo engine={useAssistantEngine()} {...props} />;

function EngineLogo({ engine, ...props }: LogoProps & { engine: AssistantEngine }) {
  if (engine === 'orvya') return <OrvyaIA {...props} />;
  if (!props.forma || props.forma === 'simbolo')
    return <ChatgptIcon size={props.tamanho} className={props.className} />;
  return (
    <span className={cn('inline-flex items-center gap-2 text-base font-medium', props.className)}>
      <ChatgptIcon size={20} />
      ChatGPT
    </span>
  );
}

/** A marca parada ao lado do nome escrito ou num botão com rótulo. */
export function AssistantMark({
  size = 16,
  engine,
  className,
}: {
  size?: number;
  engine?: AssistantEngine;
  className?: string;
}) {
  return <AssistantLogo engine={engine} tamanho={Math.max(16, size)} rotulo="" className={className} />;
}
