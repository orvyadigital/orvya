import { useParams, useSearchParams } from 'react-router-dom';
import { ConnectReturn } from './ConnectReturn';
import { CONNECTION_RESULTS, CONNECTIONS_CHANNEL, type ConnectionMessage } from './usePersonalConnect';

const SERVICES: Record<string, string> = {
  'google-drive': 'Google Drive',
  onedrive: 'OneDrive',
  dropbox: 'Dropbox',
  box: 'Box',
  chatgpt: 'ChatGPT',
};

/** Volta da janela de conexão de uma conta pessoal (`/app/conexao/:service?resultado=…`). */
export default function ConnectReturnPage() {
  const { service = '' } = useParams();
  const [params] = useSearchParams();
  const result = params.get('resultado') ?? 'falhou';
  const name = SERVICES[service] ?? 'serviço';
  return (
    <ConnectReturn
      channel={CONNECTIONS_CHANNEL}
      message={{ service, result } satisfies ConnectionMessage}
      title={result === 'conectado' ? `${name} conectado` : `Conexão com o ${name}`}
      text={
        result === 'conectado'
          ? 'Você já pode fechar esta janela e voltar ao Orvya.'
          : (CONNECTION_RESULTS[result] ?? CONNECTION_RESULTS.falhou)
      }
      to={`/app/integrations${SERVICES[service] ? `/${service}` : ''}`}
      action="Ir para as integrações"
    />
  );
}
