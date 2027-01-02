import { useState } from 'react';
import { DescriptionList, Field, FormModal, TextInput } from '@orvya/ui';
import { api } from '@/lib/api';
import { ClientCredentialsFields } from './ClientCredentialsFields';
import { PersonalAppPanel, personalAppPath, type PersonalApp } from './PersonalAppPanel';
import { code, secretRequired, useIntegrationMutation } from './shared';

interface DriveApp extends PersonalApp {
  apiKeyMasked: string | null;
  projectNumber: string | null;
  javascriptOrigin: string;
}

/** Integrações › Google Drive: o aplicativo do Orvya no Google Cloud, que as pessoas dos escritórios autorizam. */
export const DrivePanel = () => (
  <PersonalAppPanel<DriveApp>
    service="google-drive"
    name="Google Drive"
    env="GOOGLE_DRIVE_CLIENT_ID"
    rows={(d) => [
      ['Chave de API', d.apiKeyMasked ?? '—'],
      ['Número do projeto', code(d.projectNumber)],
      ['Origem JavaScript', code(d.javascriptOrigin)],
    ]}
    removal="O Google Drive deixa de aparecer nos escritórios. As contas conectadas e as pastas vinculadas voltam se as mesmas credenciais forem configuradas de novo."
    editor={DriveModal}
  />
);

function DriveModal({ current, onClose }: { current: DriveApp; onClose: () => void }) {
  const [clientId, setClientId] = useState(current.clientId ?? '');
  const [clientSecret, setSecret] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [projectNumber, setProject] = useState(current.projectNumber ?? '');
  const m = useIntegrationMutation(
    () =>
      api.put(personalAppPath('google-drive'), {
        enabled: current.clientId ? current.enabled : true,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim() || null,
        apiKey: apiKey.trim() || null,
        projectNumber: projectNumber.trim(),
      }),
    { loading: 'Salvando o Google Drive…', success: 'Google Drive salvo.', onDone: onClose },
  );
  const idOk = /^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId.trim());
  const projectOk = /^\d{6,20}$/.test(projectNumber.trim());
  return (
    <FormModal
      open
      onClose={onClose}
      title="Configurar Google Drive"
      confirmLabel="Salvar"
      loading={m.isPending}
      onConfirm={() => m.mutate()}
      disabled={
        !idOk ||
        !projectOk ||
        (secretRequired(current, clientId) && !clientSecret.trim()) ||
        (!current.apiKeyMasked && !apiKey.trim())
      }
    >
      <p className="muted m-0">
        No Google Cloud, ative a Google Drive API e a Google Picker API, crie um ID do cliente OAuth do tipo
        “Aplicativo da Web” com os endereços abaixo e uma chave de API. Restrinja a chave a este site e a
        https://docs.google.com. Escopos usados: drive.file e drive.readonly.
      </p>
      <DescriptionList
        items={[
          ['URI de redirecionamento autorizado', <code className="break-all">{current.redirectUri}</code>],
          ['Origem JavaScript autorizada', <code className="break-all">{current.javascriptOrigin}</code>],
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
      <Field
        label="Chave de API"
        required={!current.apiKeyMasked}
        htmlFor="gd-key"
        hint={
          current.apiKeyMasked
            ? 'Deixe em branco para manter a atual.'
            : 'Abre a janela de escolha de arquivos.'
        }
      >
        <TextInput
          id="gd-key"
          type="password"
          autoComplete="new-password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
        />
      </Field>
      <Field
        label="Número do projeto"
        required
        htmlFor="gd-project"
        hint="Google Cloud › IAM e administrador › Configurações."
        error={projectNumber && !projectOk ? 'O número do projeto só tem algarismos.' : null}
      >
        <TextInput
          id="gd-project"
          inputMode="numeric"
          autoComplete="off"
          value={projectNumber}
          onChange={(e) => setProject(e.target.value)}
          invalid={!!projectNumber && !projectOk}
        />
      </Field>
    </FormModal>
  );
}
