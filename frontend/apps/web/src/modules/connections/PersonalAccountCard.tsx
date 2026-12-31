import type { ReactNode } from 'react';
import { Button, Card, useConfirm } from '@orvya/ui';

/** Situação de uma conta conectada num serviço. */
export interface ConnectionState {
  connected: boolean;
  /** `null`: nenhuma conta. */
  status: 'ACTIVE' | 'RECONNECT_REQUIRED' | null;
}

/** Conta que a própria pessoa conectou num serviço, como a API a devolve. */
export interface PersonalAccount extends ConnectionState {
  /** O serviço está disponível para ela: sem isso, nada dele aparece no app. */
  enabled: boolean;
  email: string | null;
  name: string | null;
  connectedAt: string | null;
}

/** Cartão da conta (da pessoa ou, no Claude, do escritório) na página da integração: quem está conectado, conectar e desconectar. */
export function PersonalAccountCard({
  icon,
  account,
  emptyText = 'Só você usa a conta que conectar.',
  connectedText,
  connectLabel,
  connecting,
  onConnect,
  disconnect,
  children,
}: {
  icon: ReactNode;
  account: (ConnectionState & Partial<Pick<PersonalAccount, 'email' | 'name'>>) | null | undefined;
  /** Sem conta conectada. */
  emptyText?: string;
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
  // Há serviço que não informa o e-mail: quem diz se existe conta é a situação dela.
  const exists = !!account?.status;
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
            {exists ? account.email || account.name || 'Sua conta' : 'Nenhuma conta conectada'}
          </p>
          <p className="m-0 text-sm text-muted-foreground">
            {account?.connected
              ? connectedText
              : exists
                ? 'O acesso venceu ou foi retirado. Conecte de novo.'
                : emptyText}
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
          {exists && (
            <Button variant="outline" loading={disconnect.loading} onClick={() => void askDisconnect()}>
              Desconectar
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
