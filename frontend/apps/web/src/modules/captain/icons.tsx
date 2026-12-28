import type { ReactNode } from 'react';
import { OrvyaIA } from './OrvyaIA';

/** Marca do Orvya IA, parada, ao lado do nome escrito ou num botão com rótulo: o símbolo, sempre com 16 px ou mais. */
export function CaptainMark({ size = 16, className }: { size?: number; className?: string }) {
  return <OrvyaIA tamanho={Math.max(16, size)} rotulo="" className={className} />;
}

/** O Orvya IA trabalhando: o símbolo em movimento e o que está sendo feito. */
export function CaptainWorking({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
      <OrvyaIA tamanho={16} estado="pensando" rotulo="" />
      {children}
    </span>
  );
}
