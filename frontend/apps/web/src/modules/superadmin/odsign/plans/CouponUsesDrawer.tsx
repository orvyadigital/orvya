import type { ReactNode } from 'react';
import { Modal } from '@orvya/ui';
import { date, money } from '@/lib/format';
import { useOdsJson } from '../client';
import { OdsLink, OdsLoad } from '../ui';

interface Use {
  id: number;
  account: string;
  /** Página da conta; nulo para quem não acessa Contas. */
  url: string | null;
  plan: string | null;
  at: string | null;
}
interface ConfirmedUse extends Use {
  discount: number;
  value: number;
}

const UseRow = ({ use, when, children }: { use: Use; when: string; children?: ReactNode }) => (
  <li className="flex items-center justify-between gap-3 py-2.5">
    <div className="min-w-0">
      <p className="m-0 text-sm font-medium [overflow-wrap:anywhere]">
        <OdsLink href={use.url}>{use.account}</OdsLink>
      </p>
      <p className="m-0 text-xs text-muted-foreground">
        {[use.plan, use.at ? `${when} ${date(use.at)}` : null].filter(Boolean).join(' · ')}
      </p>
    </div>
    {children}
  </li>
);

/** Contas que usaram o cupom (pagamento confirmado) e os pedidos aguardando pagamento. */
export function CouponUsesDrawer({
  coupon,
  onClose,
}: {
  coupon: { id: number; code: string };
  onClose: () => void;
}) {
  const q = useOdsJson<{ used: ConfirmedUse[]; held: Use[] }>(`/planos/cupons/${coupon.id}/usos`);
  const list = 'm-0 list-none divide-y divide-border p-0';
  return (
    <Modal open placement="drawer" size="medium" onClose={onClose} title={`Usos do cupom ${coupon.code}`}>
      <OdsLoad query={q}>
        {({ used, held }) => (
          <div className="flex flex-col gap-6">
            <section aria-label="Usos confirmados">
              <h3 className="m-0 mb-2 text-sm font-semibold">Confirmados ({used.length})</h3>
              {used.length ? (
                <ul className={list}>
                  {used.map((u) => (
                    <UseRow key={u.id} use={u} when="em">
                      <p className="m-0 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                        {money(u.discount)} de desconto
                        <span className="block">{money(u.value)} por ciclo</span>
                      </p>
                    </UseRow>
                  ))}
                </ul>
              ) : (
                <p className="m-0 text-sm text-muted-foreground">Ninguém usou este cupom ainda.</p>
              )}
            </section>
            {held.length > 0 && (
              <section aria-label="Aguardando pagamento">
                <h3 className="m-0 mb-1 text-sm font-semibold">Aguardando pagamento ({held.length})</h3>
                <p className="m-0 mb-2 text-sm text-muted-foreground">
                  Cada pedido segura uma vaga do limite por até 7 dias; o uso só conta com o pagamento.
                </p>
                <ul className={list}>
                  {held.map((h) => (
                    <UseRow key={h.id} use={h} when="pedido em" />
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </OdsLoad>
    </Modal>
  );
}
