import { useState } from 'react';
import { Banner, DescriptionList, FormModal } from '@orvya/ui';
import { api } from '@/lib/api';
import { ClientCredentialsFields } from './ClientCredentialsFields';
import { PersonalAppPanel, personalAppPath, type PersonalApp } from './PersonalAppPanel';
import { useIntegrationMutation } from './shared';

/** Integrações › ChatGPT: o aplicativo do Orvya na OpenAI, que as pessoas dos escritórios autorizam. */
export const ChatgptPanel = () => (
  <PersonalAppPanel<PersonalApp>
    service="chatgpt"
    name="ChatGPT"
    env="CHATGPT_CLIENT_ID"
    notice={
      <Banner tone="info" title="Depende da aprovação da OpenAI">
        Em serviços na internet, a OpenAI só libera o uso do plano da pessoa, e do logo do ChatGPT, para
        aplicativos aprovados.{' '}
        <a
          href="https://openai.com/form/sign-in-with-chatgpt-interest/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Pedir acesso
        </a>
        . Ligue só depois de receber as credenciais.
      </Banner>
    }
    removal="O ChatGPT deixa de aparecer nos escritórios e quem o usava volta ao Orvya IA. As contas conectadas voltam se as mesmas credenciais forem configuradas de novo."
    editor={ChatgptModal}
  />
);

function ChatgptModal({ current, onClose }: { current: PersonalApp; onClose: () => void }) {
  const [clientId, setClientId] = useState(current.clientId ?? '');
  const [clientSecret, setSecret] = useState('');
  const m = useIntegrationMutation(
    () =>
      api.put(personalAppPath('chatgpt'), {
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim() || null,
      }),
    { loading: 'Salvando o ChatGPT…', success: 'ChatGPT salvo.', onDone: onClose },
  );
  const idOk = /^oaiapp_[\w-]+$/.test(clientId.trim());
  return (
    <FormModal
      open
      onClose={onClose}
      title="Configurar ChatGPT"
      confirmLabel="Salvar"
      loading={m.isPending}
      onConfirm={() => m.mutate()}
      disabled={!idOk || (!current.secretMasked && !clientSecret.trim())}
    >
      <p className="muted m-0">
        Use as credenciais que a OpenAI entregar ao aprovar o aplicativo e cadastre lá o endereço abaixo.
        Salvar não liga a integração.
      </p>
      <DescriptionList
        items={[['URI de redirecionamento', <code className="break-all">{current.redirectUri}</code>]]}
      />
      <ClientCredentialsFields
        idPrefix="cg"
        clientId={clientId}
        onClientId={setClientId}
        invalidId={!idOk ? 'O Client ID começa com oaiapp_.' : null}
        secret={clientSecret}
        onSecret={setSecret}
        secretSaved={!!current.secretMasked}
      />
    </FormModal>
  );
}
