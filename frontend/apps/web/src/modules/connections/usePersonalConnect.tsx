import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@orvya/ui';
import { errorMessage } from '@/lib/api';
import { ConnectDialog, type ConnectGuide, type ConnectPhase } from './ConnectDialog';
import { popupFeatures } from './popup';

/** Canal entre a página de volta (/app/conexao/:service) e a tela que abriu a janela. */
export const CONNECTIONS_CHANNEL = 'orvya:conexoes';
export interface ConnectionMessage {
  service: string;
  result: string;
}

/** O que cada resultado da volta quer dizer para quem está conectando. */
export const CONNECTION_RESULTS: Record<string, string> = {
  cancelado: 'A conexão foi cancelada.',
  expirado: 'A tentativa de conexão venceu. Comece de novo.',
  sessao: 'A conexão começou em outra sessão do Orvya. Comece de novo.',
  'sem-permissao': 'Seu acesso a este escritório não está ativo.',
  'sem-acesso': 'Faltou permitir o acesso pedido. Conecte de novo e deixe a opção marcada.',
  'sem-arquivos': 'Esta conta da Microsoft não tem o OneDrive. Conecte com outra.',
  aprovacao:
    'A sua empresa pede que o administrador do Microsoft 365 autorize o Orvya antes. Peça a ele ou use a sua conta pessoal.',
  indisponivel: 'Esta conexão não está disponível no momento.',
  falhou: 'Não foi possível concluir a conexão. Tente de novo.',
};

const POLL_MS = 3000;
const MAX_WAIT_MS = 10 * 60 * 1000;

/**
 * Conexão da conta da própria pessoa num serviço. `connect` abre a janela em etapas (`guide`) e responde `true` quando a
 * conta fica conectada, ou `false` se a pessoa desistir. A janela do serviço abre em branco no clique do último passo, para
 * o navegador não bloquear. A volta chega pelo BroadcastChannel e, como rede de segurança, pela consulta a cada 3 s. Se não
 * deu certo, a pessoa volta aos passos, para tentar de novo. Janela bloqueada: segue na mesma aba.
 */
export function usePersonalConnect({
  service,
  guide,
  known = false,
  start,
  check,
  onConnected,
}: {
  service: string;
  guide: ConnectGuide;
  /** Já houve conta conectada: começa nos passos, sem a apresentação. */
  known?: boolean;
  start: () => Promise<{ url: string }>;
  /** A conta já está conectada? */
  check: () => Promise<boolean>;
  onConnected: () => void;
}) {
  const toast = useToast();
  const { name } = guide;
  const [phase, setPhase] = useState<ConnectPhase>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<((connected: boolean) => void) | null>(null);
  const latest = useRef({ known, check, onConnected });
  latest.current = { known, check, onConnected };

  /** Fecha a janela e responde a quem espera. */
  const close = useCallback((connected = false) => {
    setUrl(null);
    setPhase(null);
    pending.current?.(connected);
    pending.current = null;
  }, []);

  const settle = useCallback(
    (result: string) => {
      if (result === 'conectado') {
        latest.current.onConnected();
        toast.success(`${name} conectado.`);
        close(true);
      } else if (result === 'cancelado') {
        toast.info(CONNECTION_RESULTS.cancelado);
        close();
      } else {
        toast.error(CONNECTION_RESULTS[result] ?? CONNECTION_RESULTS.falhou);
        setUrl(null);
        setPhase('steps');
      }
    },
    [close, name, toast],
  );

  const connect = useCallback((): Promise<boolean> => {
    // Quem esperava a tentativa anterior não fica preso a ela.
    pending.current?.(false);
    setUrl(null);
    setPhase(latest.current.known ? 'steps' : 'intro');
    return new Promise<boolean>((resolve) => {
      pending.current = resolve;
    });
  }, []);

  const launch = async () => {
    const popup = window.open('', `orvya-${service}`, popupFeatures());
    setBusy(true);
    try {
      const { url: target } = await start();
      // Desistiu enquanto o Orvya preparava a tentativa.
      if (!pending.current) popup?.close();
      else if (popup) {
        popup.location.href = target;
        setUrl(target);
        setPhase('waiting');
      } else window.location.assign(target);
    } catch (e) {
      popup?.close();
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!url) return;
    const channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CONNECTIONS_CHANNEL) : null;
    if (channel)
      channel.onmessage = (e: MessageEvent<ConnectionMessage>) => {
        if (e.data?.service === service) settle(e.data.result);
      };
    const poll = window.setInterval(() => {
      latest.current.check().then(
        (connected) => connected && settle('conectado'),
        () => undefined,
      );
    }, POLL_MS);
    const deadline = window.setTimeout(() => settle('expirado'), MAX_WAIT_MS);
    return () => {
      channel?.close();
      window.clearInterval(poll);
      window.clearTimeout(deadline);
    };
  }, [url, service, settle]);

  // A tela saiu com a janela aberta: quem espera a resposta não fica preso.
  useEffect(() => () => pending.current?.(false), []);

  const dialog = (
    <ConnectDialog
      guide={guide}
      phase={phase}
      known={known}
      onPhase={setPhase}
      onClose={() => close()}
      launch={{ loading: busy, run: () => void launch() }}
      waiting={{
        text: 'Entre na sua conta e permita o acesso.',
        reopen: () => {
          if (url) window.open(url, `orvya-${service}`, popupFeatures());
        },
      }}
    />
  );
  return { connect, busy: busy || !!url, dialog };
}
