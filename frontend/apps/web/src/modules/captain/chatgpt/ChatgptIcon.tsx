import { BrandIcon } from '@/components/BrandIcon';

/** Símbolo oficial da OpenAI, usado ao lado do nome ChatGPT: só em preto ou, no tema escuro, em branco, como a marca pede. */
export const ChatgptIcon = (props: { size?: number; className?: string }) => (
  <BrandIcon file="chatgpt.svg" {...props} />
);
