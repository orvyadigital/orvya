import type { ReactNode } from 'react';
import { Button, Card, useConfirm } from '@orvya/ui';

/** Conta que a própria pessoa conectou num serviço, como a API a devolve. */
export interface PersonalAccount {
  /** O serviço está disponível para ela: sem isso, nada dele aparece no app. */
  enabled: boolean;
  connected: boolean;
  status: 'ACTIVE' | 'RECONNECT_REQUIRED' | null;
  email: string | null;
  name: string | null;
  connectedAt: string | null;
}

/** Cartão da conta pessoal na página da integração: quem está conectado, conectar e desconectar. */
export function PersonalAccountCard({
  icon,
  account,
  connectedText,
  connectLabel,
  connecting,
  onConnect,
  disconnect,
  children,
}: {
  icon: ReactNode;
  account: PersonalAccount | null | undefined;
  connectedText: string;
  connectLabel: string;
  connecting: boolean;
  onConnect: () => void;
  /** O que a pessoa confirma antes, e a ação. */
  disconnect: { title: string; message: string; run: () => void; loading?: boolean };
  /** Outras ações da conta conectada. */
  children?: ReactNode;
}) {
  const confirm = useConfirm();
  const askDisconnect = async () => {
    const { title, message, run } = disconnect;
    if (await confirm({ title, message, confirmLabel: 'Desconectar' })) run();
  };
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-4">
        {icon}
        <div className="min-w-0 flex-1">
          <p className="m-0 font-medium [overflow-wrap:anywhere]">
            {account?.email ?? 'Nenhuma conta conectada'}
          </p>
          <p className="m-0 text-sm text-muted-foreground">
            {account?.connected
              ? connectedText
              : account?.email
                ? 'O acesso venceu ou foi retirado. Conecte de novo.'
                : 'Só você usa a conta que conectar.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {account?.connected ? (
            children
          ) : (
            <Button loading={connecting} onClick={onConnect}>
              {connectLabel}
            </Button>
          )}
          {account?.email && (
            <Button variant="outline" loading={disconnect.loading} onClick={() => void askDisconnect()}>
              Desconectar
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
