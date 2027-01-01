import { date } from '@/lib/format';
import { PersonalAccountCard } from '@/modules/connections/PersonalAccountCard';
import type { DriveKey } from './formats';
import { useDrive } from './DriveProvider';

/** Integrações › Google Drive, OneDrive, Dropbox e Box: a conta da própria pessoa. */
export function DriveSettings({ service: key }: { service: DriveKey }) {
  const drive = useDrive(key);
  const { name, Icon, leaving } = drive.service;
  return (
    <div className="max-w-[960px]">
      <PersonalAccountCard
        icon={<Icon size={32} />}
        account={drive.status}
        connectedText={`Conectada em ${date(drive.status?.connectedAt)}`}
        connectLabel={`Conectar ${name}`}
        connecting={drive.connecting}
        onConnect={() => void drive.connect()}
        disconnect={{
          title: `Desconectar o ${name}?`,
          message: ['Os documentos que já estão no Orvya e as pastas vinculadas continuam.', leaving]
            .filter(Boolean)
            .join(' '),
          run: () => void drive.disconnect(),
        }}
      />
    </div>
  );
}
