import { useState } from 'react';
import { Banner, DescriptionList, Field, FormModal, TextInput } from '@orvya/ui';
import { api } from '@/lib/api';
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
        . Informe o Client ID que ela entregar.
      </Banner>
    }
    removal="O ChatGPT deixa de aparecer nos escritórios e quem o usava volta ao Orvya IA. As contas conectadas voltam se as mesmas credenciais forem configuradas de novo."
    editor={ChatgptModal}
  />
);

function ChatgptModal({ current, onClose }: { current: PersonalApp; onClose: () => void }) {
  const [clientId, setClientId] = useState(current.clientId ?? '');
  const m = useIntegrationMutation(() => api.put(personalAppPath('chatgpt'), { clientId: clientId.trim() }), {
    loading: 'Salvando o ChatGPT…',
    success: 'ChatGPT salvo.',
    onDone: onClose,
  });
  const idOk = /^oaiapp_[\w-]+$/.test(clientId.trim());
  return (
    <FormModal
      open
      onClose={onClose}
      title="Configurar ChatGPT"
      confirmLabel="Salvar"
      loading={m.isPending}
      onConfirm={() => m.mutate()}
      disabled={!idOk}
    >
      <p className="muted m-0">
        Use o Client ID que a OpenAI entregar ao aprovar o aplicativo e cadastre lá o endereço abaixo.
      </p>
      <DescriptionList
        items={[['URI de redirecionamento', <code className="break-all">{current.redirectUri}</code>]]}
      />
      <Field
        label="Client ID"
        required
        htmlFor="cg-id"
        error={clientId && !idOk ? 'O Client ID começa com oaiapp_.' : null}
      >
        <TextInput
          id="cg-id"
          autoComplete="off"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          invalid={!!clientId && !idOk}
        />
      </Field>
    </FormModal>
  );
}
