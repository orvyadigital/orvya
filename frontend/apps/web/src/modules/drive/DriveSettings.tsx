import { date } from '@/lib/format';
import { PersonalAccountCard } from '@/modules/connections/PersonalAccountCard';
import { DriveIcon } from './DriveIcon';
import { useDrive } from './DriveProvider';

/** Integrações › Google Drive: a conta da própria pessoa. */
export function DriveSettings() {
  const drive = useDrive();
  return (
    <div className="flex max-w-[960px] flex-col gap-6">
      <PersonalAccountCard
        icon={<DriveIcon size={32} />}
        account={drive.status}
        connectedText={`Conectada em ${date(drive.status?.connectedAt)}`}
        connectLabel="Conectar Google Drive"
        connecting={drive.connecting}
        onConnect={() => void drive.connect()}
        disconnect={{
          title: 'Desconectar o Google Drive?',
          message: 'Os documentos que já estão no Orvya e as pastas vinculadas continuam.',
          run: () => void drive.disconnect(),
        }}
      />
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
        <li>
          Escolha arquivos do Google Drive em qualquer campo de anexo, inclusive nas assinaturas digitais.
        </li>
        <li>Salve no Google Drive os documentos do Orvya e os envelopes assinados.</li>
        <li>Vincule uma pasta a cada processo, contato e atendimento.</li>
        <li>O Orvya só acessa os arquivos que você escolher e os que ele mesmo salvar.</li>
      </ul>
    </div>
  );
}
