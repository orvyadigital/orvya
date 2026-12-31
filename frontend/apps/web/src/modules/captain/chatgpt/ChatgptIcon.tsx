import { cn } from '@orvya/ui/lib/utils';

/** Símbolo oficial da OpenAI, usado ao lado do nome ChatGPT: só em preto ou, no tema escuro, em branco, como a marca pede. */
export function ChatgptIcon({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <img
      src="/brand/integrations/chatgpt.svg"
      alt=""
      width={size}
      height={size}
      className={cn('shrink-0 object-contain dark:invert', className)}
    />
  );
}
