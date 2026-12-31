import { useState } from 'react';
import type { Connection, ConnectionMode, ConnectionsOverview } from '@/modules/whatsapp/api';
import { ConnectionModal } from '@/modules/whatsapp/ConnectionModal';
import { ConnectQrModal } from '@/modules/whatsapp/ConnectQrModal';
import { ConnectModal } from '@/modules/whatsapp/ConnectWhatsApp';

/** A conexão na forma escolhida e, com o número conectado, quem o atende: as mesmas janelas de Integrações › WhatsApp. */
export default function WhatsAppConnectHost({
  mode,
  signup,
  onClose,
}: {
  mode: ConnectionMode;
  signup: ConnectionsOverview['signup'];
  onClose: () => void;
}) {
  const [connection, setConnection] = useState<Connection | null>(null);
  if (connection) return <ConnectionModal connection={connection} fresh onClose={onClose} />;
  if (mode === 'QR') return <ConnectQrModal onClose={onClose} onConnected={setConnection} />;
  return signup ? (
    <ConnectModal mode={mode} signup={signup} onClose={onClose} onConnected={setConnection} />
  ) : null;
}
