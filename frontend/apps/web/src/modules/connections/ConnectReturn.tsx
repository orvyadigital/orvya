import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, PageTitle, Spinner } from '@orvya/ui';
import { AccessCard, AccessPage } from '@/pages/access/AccessFrame';

/**
 * Volta de uma janela de conexão (fora do menu do app e servida sem COOP): avisa a tela que a abriu, pelo canal e pelo
 * `postMessage` (só para a própria origem), e tenta fechar. Se continuar aberta (o fluxo seguiu na mesma aba, com a janela
 * bloqueada), mostra o resultado e leva às configurações.
 */
export function ConnectReturn({
  channel,
  message,
  title,
  text,
  to,
  action,
}: {
  channel: string;
  message: unknown;
  title: string;
  text: string;
  to: string;
  action: string;
}) {
  const navigate = useNavigate();
  const [stayed, setStayed] = useState(false);
  const notice = useRef({ channel, message });

  useEffect(() => {
    const { channel: name, message: data } = notice.current;
    try {
      const target = new BroadcastChannel(name);
      target.postMessage(data);
      target.close();
    } catch {
      /* navegador sem BroadcastChannel: a tela consulta a conexão */
    }
    try {
      window.opener?.postMessage(data, window.location.origin);
    } catch {
      /* vínculo cortado por COOP */
    }
    window.close();
    const t = window.setTimeout(() => setStayed(true), 600);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <AccessPage brand="static">
      <AccessCard>
        {stayed ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <PageTitle>{title}</PageTitle>
            <p className="m-0 text-sm text-muted-foreground" role="status">
              {text}
            </p>
            <Button onClick={() => navigate(to, { replace: true })}>{action}</Button>
          </div>
        ) : (
          <Spinner label="Voltando ao Orvya…" />
        )}
      </AccessCard>
    </AccessPage>
  );
}
