import { OrvyaIA } from './OrvyaIA';

/** Marca do Orvya IA, parada, ao lado do nome escrito ou num botão com rótulo: o símbolo, sempre com 16 px ou mais. */
export function CaptainMark({ size = 16, className }: { size?: number; className?: string }) {
  return <OrvyaIA tamanho={Math.max(16, size)} rotulo="" className={className} />;
}
