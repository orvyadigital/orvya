import { useRef, useState, type MouseEvent } from 'react';
import { currentOrigin } from '@/lib/origin';
import { usePageRestored } from '@/lib/usePageRestored';
import { useAccessPreview } from '@/pages/access/accessPreview';

export interface RedirectSignIn {
  purpose?: 'LOGIN' | 'SIGNUP' | 'INVITE';
  next?: string | null;
  remember?: boolean;
  invite?: string;
  /** Chamado antes de sair para o provedor (ex.: guardar o "usado da última vez"). */
  onStart?: () => void;
}

/**
 * Entrar pelo Google ou pela Microsoft: navegação de página inteira para `/api/v1/auth/<provedor>/start`, que grava o
 * estado do fluxo (state, nonce e PKCE) e redireciona. `intercept` devolve `true` para o clique não sair da página.
 */
export function useRedirectSignIn(
  provider: 'google' | 'microsoft',
  { purpose = 'LOGIN', next, remember, invite, onStart }: RedirectSignIn,
  intercept?: () => boolean,
) {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  // Desistiu na tela do provedor e voltou: o botão responde de novo.
  usePageRestored(() => {
    lock.current = false;
    setBusy(false);
  });
  const preview = useAccessPreview();
  const q = new URLSearchParams({ purpose });
  if (next) q.set('next', next);
  if (remember) q.set('remember', '1');
  if (invite) q.set('invite', invite);
  // Origem do acesso: o servidor a guarda antes de ir ao provedor, para o cadastro que voltar de lá.
  if (purpose !== 'INVITE')
    for (const [key, value] of Object.entries(currentOrigin())) if (value && !q.has(key)) q.set(key, value);
  const href = `/api/v1/auth/${provider}/start?${q}`;
  const linkProps = {
    href,
    'aria-disabled': busy || undefined,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
      // Prévia do cadastro no Super Admin: segue para a tela do provedor sem sair da página.
      if (preview) {
        preview.go(`${provider}-identity`);
        return;
      }
      if (lock.current || intercept?.()) return;
      lock.current = true;
      setBusy(true);
      onStart?.();
      window.location.assign(href);
    },
  };
  return { busy, linkProps };
}
