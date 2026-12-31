import { Button, Card, useConfirm } from '@orvya/ui';
import { date } from '@/lib/format';
import { DriveIcon } from './DriveIcon';
import { useDrive } from './DriveProvider';

/** Integrações › Google Drive: a conta da própria pessoa. */
export function DriveSettings() {
  const drive = useDrive();
  const confirm = useConfirm();
  const { status } = drive;
  const disconnect = async () => {
    const agreed = await confirm({
      title: 'Desconectar o Google Drive?',
      message: 'Os documentos que já estão no Orvya e as pastas vinculadas continuam.',
      confirmLabel: 'Desconectar',
    });
    if (agreed) await drive.disconnect();
  };
  return (
    <div className="flex max-w-[960px] flex-col gap-6">
      <Card>
        <div className="flex flex-wrap items-center gap-4">
          <DriveIcon size={32} />
          <div className="min-w-0 flex-1">
            <p className="m-0 font-medium [overflow-wrap:anywhere]">
              {status?.email ?? 'Nenhuma conta conectada'}
            </p>
            <p className="m-0 text-sm text-muted-foreground">
              {status?.connected
                ? `Conectada em ${date(status.connectedAt)}`
                : status?.email
                  ? 'O acesso venceu ou foi retirado. Conecte de novo.'
                  : 'Só você usa a conta que conectar.'}
            </p>
          </div>
          <div className="flex gap-2">
            {!status?.connected && (
              <Button loading={drive.connecting} onClick={() => void drive.connect()}>
                Conectar Google Drive
              </Button>
            )}
            {status?.email && (
              <Button variant="outline" onClick={() => void disconnect()}>
                Desconectar
              </Button>
            )}
          </div>
        </div>
      </Card>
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
