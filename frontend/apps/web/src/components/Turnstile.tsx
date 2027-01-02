import { useEffect, useRef, useState } from 'react';

type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

/**
 * Script do Cloudflare Turnstile, carregado uma vez, com o desenho explícito do widget. Se ele não vier em 15 segundos, ou
 * vier sem funcionar, a próxima tentativa baixa de novo.
 */
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let loading: Promise<TurnstileApi> | null = null;
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      loading = null;
      reject(new Error('Turnstile indisponível'));
    };
    const timeout = window.setTimeout(fail, 15_000);
    script.onload = () => {
      clearTimeout(timeout);
      if (window.turnstile) resolve(window.turnstile);
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * Confirmação de humano do Cloudflare (Turnstile), no modo gerenciado: na maioria das vezes passa sozinha. Devolve o
 * token por `onToken` (null quando expira ou falha) e avisa por `onFail` que não carregou ou deu erro. `resetKey`
 * diferente pede um token novo (cada token vale uma vez) ou tenta de novo depois da falha.
 */
export function Turnstile({
  siteKey,
  onToken,
  onFail,
  resetKey = 0,
}: {
  siteKey: string;
  onToken: (token: string | null) => void;
  onFail: () => void;
  resetKey?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const handlers = useRef({ onToken, onFail });
  handlers.current = { onToken, onFail };

  useEffect(() => {
    let closed = false;
    const fail = () => {
      if (closed) return;
      handlers.current.onToken(null);
      handlers.current.onFail();
    };
    void loadTurnstile()
      .then((api) => {
        if (closed || !box.current) return;
        widget.current = api.render(box.current, {
          sitekey: siteKey,
          language: 'pt-br',
          theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
          size: 'flexible',
          callback: (token: string) => handlers.current.onToken(token),
          'expired-callback': () => handlers.current.onToken(null),
          'error-callback': fail,
          'unsupported-callback': fail,
        });
      })
      .catch(fail);
    return () => {
      closed = true;
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey, attempt]);

  useEffect(() => {
    if (!resetKey) return;
    handlers.current.onToken(null);
    if (widget.current && window.turnstile) window.turnstile.reset(widget.current);
    // Sem widget na tela, foi o script que não veio: a carga recomeça.
    else setAttempt((n) => n + 1);
  }, [resetKey]);

  return <div ref={box} className="access-turnstile" />;
}
