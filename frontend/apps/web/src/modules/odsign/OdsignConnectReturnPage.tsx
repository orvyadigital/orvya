import { useSearchParams } from 'react-router-dom';
import { ConnectReturn } from '@/modules/connections/ConnectReturn';
import { CONNECT_CHANNEL, CONNECT_MESSAGE } from './useOdsignConnect';

const MESSAGES: Record<string, string> = {
  conectado: 'Você já pode fechar esta janela e voltar ao Orvya.',
  confirmar: 'A conta ODSign é outra: confirme na tela do Orvya.',
  cancelado: 'A conexão foi cancelada.',
  expirado: 'A tentativa de conexão venceu. Comece de novo pelo botão Conectar com ODSign.',
  sessao: 'A conexão começou em outra sessão do Orvya. Comece de novo pela tela do Orvya.',
  'sem-permissao': 'Só um administrador do escritório conecta o ODSign.',
  emissor: 'A resposta não veio do ODSign. Por segurança, a conexão não foi feita.',
  recusado: 'O ODSign recusou a conexão.',
  indisponivel: 'A conexão com o ODSign não está disponível no momento.',
  falhou: 'Não foi possível concluir a conexão com o ODSign. Tente de novo.',
};

/**
 * Volta da janela do ODSign (`/app/odsign/conexao?resultado=…&tentativa=…`). Se a janela não fechar, leva às configurações,
 * que terminam a conexão pela tentativa.
 */
export default function OdsignConnectReturnPage() {
  const [params] = useSearchParams();
  const result = params.get('resultado') ?? 'falhou';
  const attemptId = params.get('tentativa');
  return (
    <ConnectReturn
      channel={CONNECT_CHANNEL}
      message={{ type: CONNECT_MESSAGE, attemptId, result }}
      title={result === 'conectado' ? 'ODSign conectado' : 'Conexão com o ODSign'}
      text={MESSAGES[result] ?? MESSAGES.falhou}
      to={`/app/odsign/settings${attemptId ? `?tentativa=${encodeURIComponent(attemptId)}` : ''}`}
      action="Ir para as configurações do ODSign"
    />
  );
}
