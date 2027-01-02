import { useState } from 'react';
import { DescriptionList, FormModal } from '@orvya/ui';
import { api } from '@/lib/api';
import { ClientCredentialsFields } from './ClientCredentialsFields';
import { PersonalAppPanel, personalAppPath, type PersonalApp } from './PersonalAppPanel';
import { secretRequired, useIntegrationMutation } from './shared';

/** Integrações › Google Drive: o aplicativo do Orvya no Google Cloud, que as pessoas dos escritórios autorizam. */
export const DrivePanel = () => (
  <PersonalAppPanel
    service="google-drive"
    name="Google Drive"
    env="GOOGLE_DRIVE_CLIENT_ID"
    removal="O Google Drive deixa de aparecer nos escritórios. As contas conectadas e as pastas vinculadas voltam se as mesmas credenciais forem configuradas de novo."
    editor={DriveModal}
  />
);

function DriveModal({ current, onClose }: { current: PersonalApp; onClose: () => void }) {
  const [clientId, setClientId] = useState(current.clientId ?? '');
  const [clientSecret, setSecret] = useState('');
  const m = useIntegrationMutation(
    () =>
      api.put(personalAppPath('google-drive'), {
        enabled: current.clientId ? current.enabled : true,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim() || null,
      }),
    { loading: 'Salvando o Google Drive…', success: 'Google Drive salvo.', onDone: onClose },
  );
  const idOk = /^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId.trim());
  return (
    <FormModal
      open
      onClose={onClose}
      title="Configurar Google Drive"
      confirmLabel="Salvar"
      loading={m.isPending}
      onConfirm={() => m.mutate()}
      disabled={!idOk || (secretRequired(current, clientId) && !clientSecret.trim())}
    >
      <p className="muted m-0">
        No Google Cloud, ative a Google Drive API e crie um ID do cliente OAuth do tipo “Aplicativo da Web”
        com o endereço abaixo. Escopos usados: drive.file e drive.readonly.
      </p>
      <DescriptionList
        items={[
          ['URI de redirecionamento autorizado', <code className="break-all">{current.redirectUri}</code>],
        ]}
      />
      <ClientCredentialsFields
        idPrefix="gd"
        clientId={clientId}
        onClientId={setClientId}
        invalidId={!idOk ? 'O Client ID termina em .apps.googleusercontent.com.' : null}
        secret={clientSecret}
        onSecret={setSecret}
        current={current}
      />
    </FormModal>
  );
}
