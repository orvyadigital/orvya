import { date } from '@/lib/format';
import { PersonalAccountCard } from '@/modules/connections/PersonalAccountCard';
import type { DriveKey } from './formats';
import { useDrive } from './DriveProvider';

/** Integrações › Google Drive, OneDrive, Dropbox e Box: a conta da própria pessoa. */
export function DriveSettings({ service: key }: { service: DriveKey }) {
  const drive = useDrive(key);
  const { name, Icon, access, leaving } = drive.service;
  return (
    <div className="flex max-w-[960px] flex-col gap-6">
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
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
        <li>Escolha arquivos do {name} em qualquer campo de anexo, inclusive nas assinaturas digitais.</li>
        <li>Salve no {name} os documentos do Orvya e os envelopes assinados.</li>
        <li>Vincule uma pasta a cada processo, contato e atendimento.</li>
        {access.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </div>
  );
}
