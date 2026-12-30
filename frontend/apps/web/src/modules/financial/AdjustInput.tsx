import type { ComponentProps } from 'react';
import { MoneyInput, PercentInput } from '@orvya/ui';

/** Valor de uma multa ou de um desconto: em reais quando é fixo, em percentual nos demais. */
export function AdjustInput({ fixed, ...props }: ComponentProps<typeof PercentInput> & { fixed: boolean }) {
  return fixed ? <MoneyInput {...props} /> : <PercentInput {...props} />;
}
