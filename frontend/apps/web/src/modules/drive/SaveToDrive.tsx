import { CircleIconButton, LOCKED_LOOK } from '@orvya/ui';
import { useDrives, type DriveSaveInput } from './DriveProvider';

/** Botões "Salvar no Google Drive", "Salvar no OneDrive" etc. de um documento, dos serviços ligados; bloqueados sem a conta conectada. */
export function SaveToDrive({ input }: { input: DriveSaveInput }) {
  return useDrives().map(({ service: { key, name, Icon }, locked, save }) => (
    <CircleIconButton
      key={key}
      label={locked ? `Conectar o ${name} para salvar` : `Salvar no ${name}`}
      className={locked ? LOCKED_LOOK : undefined}
      onClick={() => void save(input)}
    >
      <Icon />
    </CircleIconButton>
  ));
}
