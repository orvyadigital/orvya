import { cn } from '@orvya/ui/lib/utils';
import { BrandIcon } from '@/components/BrandIcon';

/** Símbolo oficial da OpenAI, usado ao lado do nome ChatGPT: só em preto ou, no tema escuro, em branco, como a marca pede. */
export const ChatgptIcon = ({ className, ...props }: { size?: number; className?: string }) => (
  <BrandIcon file="chatgpt.svg" className={cn('dark:invert', className)} {...props} />
);
