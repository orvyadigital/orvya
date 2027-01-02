import { useState, type ReactNode } from 'react';
import { DescriptionList, FormModal } from '@orvya/ui';
import { api } from '@/lib/api';
import { ClientCredentialsFields } from './ClientCredentialsFields';
import { PersonalAppPanel, personalAppPath, type PersonalApp } from './PersonalAppPanel';
import { secretRequired, useIntegrationMutation } from './shared';

/** Serviço de arquivos com um aplicativo só dele, que pede apenas o Client ID e o Client Secret. */
interface CloudApp {
  service: 'dropbox' | 'box';
  name: string;
  env: string;
  /** Como criar o aplicativo. */
  steps: ReactNode;
  /** Onde copiar as credenciais, quando o serviço as chama por outro nome. */
  secretHint?: string;
}

const DROPBOX: CloudApp = {
  service: 'dropbox',
  name: 'Dropbox',
  env: 'DROPBOX_CLIENT_ID',
  steps: (
    <>
      No App Console do Dropbox, crie um aplicativo com acesso “Scoped access” e “Full Dropbox”. Em
      Permissions, marque account_info.read, files.metadata.read, files.content.read e files.content.write e
      salve. Em Settings, acrescente o endereço abaixo a “Redirect URIs” e copie a App key (Client ID) e o App
      secret (Client Secret). Até a aprovação de produção do Dropbox, o aplicativo aceita um número limitado
      de contas.
    </>
  ),
  secretHint: 'É o App secret. Guardado cifrado; nunca é exibido novamente.',
};

const BOX: CloudApp = {
  service: 'box',
  name: 'Box',
  env: 'BOX_CLIENT_ID',
  steps: (
    <>
      No Developer Console do Box, crie um aplicativo do tipo Custom App com “User Authentication (OAuth
      2.0)”. Em Configuration, acrescente o endereço abaixo a “Redirect URIs”, marque só “Read and write all
      files and folders stored in Box” e copie o Client ID e o Client Secret.
    </>
  ),
};

const panel = (app: CloudApp) => {
  const Editor = (props: { current: PersonalApp; onClose: () => void }) => (
    <CloudAppModal app={app} {...props} />
  );
  return () => (
    <PersonalAppPanel
      service={app.service}
      name={app.name}
      env={app.env}
      removal={`O ${app.name} deixa de aparecer nos escritórios. As contas conectadas e as pastas vinculadas voltam se as mesmas credenciais forem configuradas de novo.`}
      editor={Editor}
    />
  );
};

/** Integrações › Dropbox e Integrações › Box: o aplicativo do Orvya em cada um, que as pessoas dos escritórios autorizam. */
export const DropboxPanel = panel(DROPBOX);
export const BoxPanel = panel(BOX);

function CloudAppModal({
  app: { service, name, steps, secretHint },
  current,
  onClose,
}: {
  app: CloudApp;
  current: PersonalApp;
  onClose: () => void;
}) {
  const [clientId, setClientId] = useState(current.clientId ?? '');
  const [clientSecret, setSecret] = useState('');
  const m = useIntegrationMutation(
    () =>
      api.put(personalAppPath(service), {
        enabled: current.clientId ? current.enabled : true,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim() || null,
      }),
    { loading: `Salvando o ${name}…`, success: `${name} salvo.`, onDone: onClose },
  );
  const idOk = /^[a-z0-9]{10,64}$/i.test(clientId.trim());
  return (
    <FormModal
      open
      onClose={onClose}
      title={`Configurar ${name}`}
      confirmLabel="Salvar"
      loading={m.isPending}
      onConfirm={() => m.mutate()}
      disabled={!idOk || (secretRequired(current, clientId) && !clientSecret.trim())}
    >
      <p className="muted m-0">{steps}</p>
      <DescriptionList
        items={[['URI de redirecionamento', <code className="break-all">{current.redirectUri}</code>]]}
      />
      <ClientCredentialsFields
        idPrefix={service}
        clientId={clientId}
        onClientId={setClientId}
        invalidId={!idOk ? 'O Client ID só tem letras e números.' : null}
        secret={clientSecret}
        onSecret={setSecret}
        current={current}
        secretHint={secretHint}
      />
    </FormModal>
  );
}
