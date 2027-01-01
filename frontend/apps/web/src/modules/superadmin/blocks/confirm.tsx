import { useCallback, type ReactNode } from 'react';
import { useConfirm } from '@orvya/ui';

export interface ConfirmDetails {
  title: string;
  details?: { label: string; value: ReactNode }[];
  body: ReactNode[];
  confirm: string;
  danger?: boolean;
}

/** Confirmação com os dados do que muda e o efeito em parágrafos. */
export function useConfirmDetails() {
  const confirm = useConfirm();
  return useCallback(
    ({ title, details, body, confirm: confirmLabel, danger }: ConfirmDetails) =>
      confirm({
        title,
        confirmLabel,
        danger,
        message: (
          <span className="flex flex-col gap-2">
            {details?.map((d) => (
              <span key={d.label} className="flex justify-between gap-4 text-sm">
                <span className="text-muted-foreground">{d.label}</span>
                <span className="text-right font-medium text-foreground">{d.value}</span>
              </span>
            ))}
            {body.map((text, i) => (
              <span key={i}>{text}</span>
            ))}
          </span>
        ),
      }),
    [confirm],
  );
}
