import { useCallback, useEffect, useRef, useState } from 'react';
import { useToast } from '@orvya/ui';
import { errorMessage } from '@/lib/api';
import { ConnectWaitModal, popupFeatures } from './popup';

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
 * Conexão da conta da própria pessoa num serviço, por janela. `connect` precisa ser chamado no clique: a janela abre em
 * branco ali mesmo, para o navegador não bloquear, e responde `true` quando a conta fica conectada. A volta chega pelo
 * BroadcastChannel e, como rede de segurança, pela consulta a cada 3 s. Janela bloqueada: segue na mesma aba.
 */
export function usePersonalConnect({
  service,
  name,
  start,
  check,
  onConnected,
}: {
  service: string;
  /** Nome do serviço como aparece na tela. */
  name: string;
  start: () => Promise<{ url: string }>;
  /** A conta já está conectada? */
  check: () => Promise<boolean>;
  onConnected: () => void;
}) {
  const toast = useToast();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<((connected: boolean) => void) | null>(null);
  const latest = useRef({ check, onConnected });
  latest.current = { check, onConnected };

  const settle = useCallback(
    (result: string) => {
      const resolve = pending.current;
      if (!resolve) return;
      pending.current = null;
      setUrl(null);
      const connected = result === 'conectado';
      if (connected) {
        latest.current.onConnected();
        toast.success(`${name} conectado.`);
      } else if (result === 'cancelado') toast.info(CONNECTION_RESULTS.cancelado);
      else if (result !== 'desistiu') toast.error(CONNECTION_RESULTS[result] ?? CONNECTION_RESULTS.falhou);
      resolve(connected);
    },
    [name, toast],
  );

  const connect = useCallback(async (): Promise<boolean> => {
    const popup = window.open('', `orvya-${service}`, popupFeatures());
    pending.current?.(false);
    pending.current = null;
    // Sem isto, se o novo início falhar, a espera da tentativa anterior fica na tela sem ninguém para encerrá-la.
    setUrl(null);
    setBusy(true);
    try {
      const { url: target } = await start();
      if (!popup) {
        window.location.assign(target);
        return false;
      }
      popup.location.href = target;
      setUrl(target);
      return await new Promise<boolean>((resolve) => {
        pending.current = resolve;
      });
    } catch (e) {
      popup?.close();
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(false);
    }
  }, [service, start, toast]);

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
    <ConnectWaitModal
      name={name}
      description="Entre na sua conta e permita o acesso."
      url={url}
      windowName={`orvya-${service}`}
      onCancel={() => settle('desistiu')}
    />
  );
  return { connect, busy, dialog };
}
