import { AssistantLogo } from './brand';

/** Marca do Orvya IA (a do Claude, com a conta do escritório conectada), parada, ao lado do nome escrito ou num botão com rótulo: o símbolo, sempre com 16 px ou mais. */
export function CaptainMark({ size = 16, className }: { size?: number; className?: string }) {
  return <AssistantLogo engine="orvya" tamanho={Math.max(16, size)} rotulo="" className={className} />;
}
