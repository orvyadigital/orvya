import { CircleIconButton } from '@orvya/ui';
import { useDrives, type DriveSaveInput } from './DriveProvider';

/** Botões "Salvar no Google Drive" e "Salvar no OneDrive" de um documento, só dos serviços ligados. */
export function SaveToDrive({ input }: { input: DriveSaveInput }) {
  return useDrives().map(({ service: { key, name, Icon }, save }) => (
    <CircleIconButton key={key} label={`Salvar no ${name}`} onClick={() => void save(input)}>
      <Icon />
    </CircleIconButton>
  ));
}
