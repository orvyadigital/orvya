import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Banner, Button, Card, DescriptionList, Field, FormModal, Skeleton, TextInput } from '@orvya/ui';
import { api } from '@/lib/api';
import { ErrorCard, useSaPerms } from '../../ui';
import { code, lastTestLabel, useIntegrationMutation } from './shared';
import { RemovalModal } from './tabs';

interface ChatgptConfig {
  source: 'env' | 'db' | null;
  enabled: boolean;
  active: boolean;
  clientId: string | null;
  secretMasked: string | null;
  redirectUri: string;
  scopes: string[];
  lastTest: { ok: boolean; at: string; error?: string } | null;
  connections: { active: number; reconnect: number };
}
const PATH = '/superadmin/integrations/chatgpt';

/** Integrações › ChatGPT: o aplicativo do Orvya na OpenAI, que as pessoas dos escritórios autorizam. */
export function ChatgptPanel() {
  const perms = useSaPerms();
  const [modal, setModal] = useState<'edit' | 'remove' | null>(null);
  const q = useQuery({
    queryKey: ['sa', 'integrations', 'chatgpt'],
    queryFn: ({ signal }) => api.get<ChatgptConfig>(PATH, undefined, { signal }),
  });
  if (q.isError) return <ErrorCard error={q.error} onRetry={q.refetch} />;
  if (!q.data) return <Skeleton count={6} height={22} />;
  const d = q.data;
  return (
    <>
      {!d.active && (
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
      )}
      <Card
        title="Configuração"
        rows={[
          [
            'Situação',
            d.active ? 'Disponível nos escritórios' : d.clientId ? 'Desligado' : 'Não configurado',
          ],
          ['Pessoas conectadas', d.connections.active],
          ['Precisam reconectar', d.connections.reconnect],
          ['Último teste', lastTestLabel(d.lastTest)],
          [
            'Origem',
            d.source === 'env' ? 'Servidor (CHATGPT_CLIENT_ID)' : d.source === 'db' ? 'Painel' : '—',
          ],
          ['Client ID', code(d.clientId)],
          ['Client Secret', d.secretMasked ?? '—'],
          ['URI de redirecionamento', code(d.redirectUri)],
          ['Escopos', d.scopes.join(', ')],
        ]}
        footer={
          perms.canWrite && d.source !== 'env' ? (
            <>
              <Button onClick={() => setModal('edit')}>Configurar</Button>
              {d.source === 'db' && (
                <Button variant="destructive" onClick={() => setModal('remove')}>
                  Remover
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      {modal === 'edit' && <ChatgptModal current={d} onClose={() => setModal(null)} />}
      <RemovalModal
        open={modal === 'remove'}
        onClose={() => setModal(null)}
        path={PATH}
        loading="Removendo o ChatGPT…"
        success="ChatGPT desligado e credenciais removidas."
        title="Remover o ChatGPT?"
      >
        O ChatGPT deixa de aparecer nos escritórios e quem o usava volta ao Orvya IA. As contas conectadas
        voltam se as mesmas credenciais forem configuradas de novo.
      </RemovalModal>
    </>
  );
}

function ChatgptModal({ current, onClose }: { current: ChatgptConfig; onClose: () => void }) {
  const [clientId, setClientId] = useState(current.clientId ?? '');
  const [clientSecret, setSecret] = useState('');
  const m = useIntegrationMutation(
    () => api.put(PATH, { clientId: clientId.trim(), clientSecret: clientSecret.trim() || null }),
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
      <Field
        label="Client Secret"
        required={!current.secretMasked}
        htmlFor="cg-secret"
        hint={
          current.secretMasked
            ? 'Deixe em branco para manter o atual.'
            : 'Guardado cifrado; nunca é exibido novamente.'
        }
      >
        <TextInput
          id="cg-secret"
          type="password"
          autoComplete="new-password"
          value={clientSecret}
          onChange={(e) => setSecret(e.target.value)}
        />
      </Field>
    </FormModal>
  );
}
