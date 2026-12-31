import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Banner } from '@orvya/ui';
import './GoogleSignIn.css';
import { SOCIAL_LOGIN_DEMO, socialLoginDemoNotice } from '@/lib/socialLoginDemo';
import { useRedirectSignIn, type RedirectSignIn } from './useRedirectSignIn';

/** Mensagens dos códigos `?erroGoogle=` devolvidos por `/auth/google/callback`. */
const GOOGLE_ERRORS: Record<string, string> = {
  indisponivel: 'O login com Google não está disponível no momento.',
  cancelado: 'O login com Google foi cancelado.',
  'sessao-expirada': 'A tentativa de login com Google expirou. Tente novamente.',
  'email-nao-verificado': 'O e-mail da sua conta Google não está verificado.',
  'vinculo-necessario':
    'Já existe uma conta Orvya com este e-mail. Entre com e-mail e senha e conecte o Google em Meu perfil › Identificação.',
  'sem-conta':
    'Não há conta Orvya ligada a esta conta Google. Peça um convite ao administrador do seu escritório.',
  'sem-acesso': 'Seu acesso está desativado. Procure o administrador do escritório.',
  desativado: 'Sua conta está desativada. Procure o administrador do escritório.',
  'convite-invalido': 'Convite inválido ou expirado. Peça um novo convite ao administrador.',
  'convite-email': 'Use a conta Google do e-mail que recebeu o convite.',
  'conta-ligada': 'Esta conta Google já está ligada a outro usuário do Orvya.',
  'cadastro-desativado': 'O cadastro de novos escritórios está desativado.',
  limite: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
  manutencao: 'A plataforma está em manutenção. Tente novamente em instantes.',
  falhou: 'Não foi possível entrar com o Google. Tente novamente.',
};

export const googleErrorMessage = (code: string) => GOOGLE_ERRORS[code] ?? GOOGLE_ERRORS.falhou;

/** Faixa de erro do retorno do Google (`?erroGoogle=<código>`). */
export function GoogleErrorBanner() {
  const [params] = useSearchParams();
  const code = params.get('erroGoogle');
  return code ? <Banner tone="danger">{googleErrorMessage(code)}</Banner> : null;
}

/** Logotipo "G" do Google (cores oficiais), exigido pelas diretrizes de marca do botão. */
export function GoogleLogo({ size = 18 }: { size?: number }) {
  return <img src="/google.svg" width={size} height={size} alt="" aria-hidden="true" />;
}

/** "Fazer login com o Google", pelo redirecionamento de `useRedirectSignIn`. */
export function GoogleButton({
  label = 'Fazer login com o Google',
  tile,
  tileText = 'Google',
  ...flow
}: RedirectSignIn & {
  label?: string;
  /** Botão com o logo e "Google", na fileira "ou continuar com" das telas de acesso (17/12/2026). */
  tile?: boolean;
  /** Texto do botão em bloco ("Google" na fileira do login; "Continuar com o Google" no cadastro). */
  tileText?: string;
}) {
  const [demo, setDemo] = useState(false);
  const { busy, linkProps } = useRedirectSignIn('google', flow, () => {
    if (SOCIAL_LOGIN_DEMO) setDemo(true);
    return SOCIAL_LOGIN_DEMO;
  });
  const content = busy ? 'Redirecionando…' : label;
  const demoNotice = demo && <Banner tone="info">{socialLoginDemoNotice('do Google')}</Banner>;
  if (tile)
    return (
      <div className="contents">
        <a
          {...linkProps}
          aria-label={label}
          aria-busy={busy || undefined}
          title={label}
          className="access-social-tile access-social-tile--light"
        >
          <span className="access-social-tile-badge" aria-hidden>
            <GoogleLogo size={14} />
          </span>
          <span>{tileText}</span>
        </a>
        {demoNotice}
      </div>
    );
  // Todos os propósitos usam o mesmo botão no padrão do Google (GoogleSignIn.css).
  return (
    <>
      <a {...linkProps} className="gsi-material-button w-full">
        <span className="gsi-material-button-state" aria-hidden="true" />
        <span className="gsi-material-button-content-wrapper">
          <span className="gsi-material-button-icon" aria-hidden="true">
            <GoogleLogo size={18} />
          </span>
          <span className="gsi-material-button-contents">{content}</span>
        </span>
      </a>
      {demoNotice}
    </>
  );
}
