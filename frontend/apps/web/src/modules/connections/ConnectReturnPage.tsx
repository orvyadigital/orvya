import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button, PageTitle, Spinner } from '@orvya/ui';
import { AccessCard, AccessPage } from '@/pages/access/AccessFrame';
import { CONNECTION_RESULTS, CONNECTIONS_CHANNEL, type ConnectionMessage } from './usePersonalConnect';

const SERVICES: Record<string, string> = { 'google-drive': 'Google Drive', chatgpt: 'ChatGPT' };

/**
 * Volta da janela de conexão de uma conta pessoal (`/app/conexao/:service?resultado=…`, fora do menu do app): avisa a tela
 * que a abriu e tenta fechar. Se continuar aberta (o fluxo seguiu na mesma aba), mostra o resultado e leva às integrações.
 */
export default function ConnectReturnPage() {
  const { service = '' } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const result = params.get('resultado') ?? 'falhou';
  const name = SERVICES[service] ?? 'serviço';
  const [stayed, setStayed] = useState(false);

  useEffect(() => {
    try {
      const channel = new BroadcastChannel(CONNECTIONS_CHANNEL);
      channel.postMessage({ service, result } satisfies ConnectionMessage);
      channel.close();
    } catch {
      /* navegador sem BroadcastChannel: a tela consulta a conexão */
    }
    window.close();
    const t = window.setTimeout(() => setStayed(true), 600);
    return () => window.clearTimeout(t);
  }, [service, result]);

  return (
    <AccessPage brand="static">
      <AccessCard>
        {stayed ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <PageTitle>{result === 'conectado' ? `${name} conectado` : `Conexão com o ${name}`}</PageTitle>
            <p className="m-0 text-sm text-muted-foreground" role="status">
              {result === 'conectado'
                ? 'Você já pode fechar esta janela e voltar ao Orvya.'
                : (CONNECTION_RESULTS[result] ?? CONNECTION_RESULTS.falhou)}
            </p>
            <Button
              onClick={() =>
                navigate(`/app/integrations${SERVICES[service] ? `/${service}` : ''}`, { replace: true })
              }
            >
              Ir para as integrações
            </Button>
          </div>
        ) : (
          <Spinner label="Voltando ao Orvya…" />
        )}
      </AccessCard>
    </AccessPage>
  );
}
