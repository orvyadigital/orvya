import { useState } from 'react';
import { DescriptionList, FormModal } from '@orvya/ui';
import { api } from '@/lib/api';
import { ClientCredentialsFields } from './ClientCredentialsFields';
import { PersonalAppPanel, personalAppPath, type PersonalApp } from './PersonalAppPanel';
import { secretRequired, useIntegrationMutation } from './shared';

/** Integrações › Login com Microsoft: o aplicativo do Orvya no Microsoft Entra, para entrar e se cadastrar. */
export const MicrosoftPanel = () => (
  <PersonalAppPanel
    service="microsoft"
    name="Login com Microsoft"
    env="MICROSOFT_CLIENT_ID"
    activeLabel="Ativa na tela de login"
    removal="O botão da Microsoft deixa de aparecer. As contas já conectadas continuam registradas e voltam a funcionar se as credenciais forem configuradas de novo. O OneDrive dos escritórios, que usa o mesmo aplicativo, também para."
    editor={MicrosoftModal}
  />
);

function MicrosoftModal({ current, onClose }: { current: PersonalApp; onClose: () => void }) {
  const [clientId, setClientId] = useState(current.clientId ?? '');
  const [clientSecret, setSecret] = useState('');
  const m = useIntegrationMutation(
    () =>
      api.put(personalAppPath('microsoft'), {
        enabled: current.clientId ? current.enabled : true,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim() || null,
      }),
    { loading: 'Salvando o Login com Microsoft…', success: 'Login com Microsoft salvo.', onDone: onClose },
  );
  const idOk = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(clientId.trim());
  return (
    <FormModal
      open
      onClose={onClose}
      title="Configurar Login com Microsoft"
      confirmLabel="Salvar"
      loading={m.isPending}
      onConfirm={() => m.mutate()}
      disabled={!idOk || (secretRequired(current, clientId) && !clientSecret.trim())}
    >
      <p className="muted m-0">
        No Microsoft Entra (Registros de aplicativo), crie um aplicativo para contas de qualquer diretório e
        contas pessoais, com o endereço abaixo na plataforma Web. Em Configuração de token, acrescente ao
        token de ID as declarações opcionais email e xms_edov: sem elas, contas de empresa não conseguem se
        cadastrar. O mesmo aplicativo serve ao OneDrive, que tem painel próprio.
      </p>
      <DescriptionList
        items={[['URI de redirecionamento', <code className="break-all">{current.redirectUri}</code>]]}
      />
      <ClientCredentialsFields
        idPrefix="ms"
        clientId={clientId}
        onClientId={(id) => setClientId(id.toLowerCase())}
        invalidId={!idOk ? 'Copie o ID do aplicativo (cliente), e não o do diretório.' : null}
        secret={clientSecret}
        onSecret={setSecret}
        current={current}
        secretHint="Copie o valor do segredo, e não o ID dele. Ele vence em até 24 meses."
      />
    </FormModal>
  );
}
