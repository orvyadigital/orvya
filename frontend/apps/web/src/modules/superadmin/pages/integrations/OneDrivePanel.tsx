import { Link } from 'react-router-dom';
import { integrationPath } from '../../paths';
import { PersonalAppPanel } from './PersonalAppPanel';

/** Integrações › OneDrive: usa o aplicativo do Login com Microsoft; aqui ficam o interruptor, a situação e o que ele exige. */
export const OneDrivePanel = () => (
  <>
    <p className="muted mt-0 mb-4">
      Usa o mesmo aplicativo e as mesmas credenciais do{' '}
      <Link className="text-primary hover:underline" to={integrationPath('microsoft')}>
        Login com Microsoft
      </Link>
      . No Microsoft Entra, acrescente a ele o endereço de retorno abaixo, na plataforma Web, e as permissões
      delegadas do Microsoft Graph offline_access e Files.ReadWrite.
    </p>
    <PersonalAppPanel service="onedrive" name="OneDrive" env="MICROSOFT_CLIENT_ID" />
  </>
);
