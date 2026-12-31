import { useSearchParams } from 'react-router-dom';
import { Banner } from '@orvya/ui';
import { useRedirectSignIn, type RedirectSignIn } from './useRedirectSignIn';

/** Mensagens dos códigos `?erroMicrosoft=` devolvidos por `/auth/microsoft/callback`. */
const MICROSOFT_ERRORS: Record<string, string> = {
  indisponivel: 'O login com a Microsoft não está disponível no momento.',
  cancelado: 'O login com a Microsoft foi cancelado.',
  'sessao-expirada': 'A tentativa de login com a Microsoft expirou. Tente novamente.',
  'email-nao-verificado':
    'A Microsoft não confirmou o e-mail desta conta. Use seu e-mail e senha e conecte a Microsoft em Meu perfil › Identificação.',
  'vinculo-necessario':
    'Já existe uma conta Orvya com este e-mail. Entre com e-mail e senha e conecte a Microsoft em Meu perfil › Identificação.',
  'sem-conta':
    'Não há conta Orvya ligada a esta conta Microsoft. Peça um convite ao administrador do seu escritório.',
  'sem-acesso': 'Seu acesso está desativado. Procure o administrador do escritório.',
  desativado: 'Sua conta está desativada. Procure o administrador do escritório.',
  'convite-invalido': 'Convite inválido ou expirado. Peça um novo convite ao administrador.',
  'convite-email': 'Use a conta Microsoft do e-mail que recebeu o convite.',
  'conta-ligada': 'Esta conta Microsoft já está ligada a outro usuário do Orvya.',
  'cadastro-desativado': 'O cadastro de novos escritórios está desativado.',
  limite: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
  manutencao: 'A plataforma está em manutenção. Tente novamente em instantes.',
  falhou: 'Não foi possível entrar com a Microsoft. Tente novamente.',
};

export const microsoftErrorMessage = (code: string) => MICROSOFT_ERRORS[code] ?? MICROSOFT_ERRORS.falhou;

/** Faixa de erro do retorno da Microsoft (`?erroMicrosoft=<código>`). */
export function MicrosoftErrorBanner() {
  const [params] = useSearchParams();
  const code = params.get('erroMicrosoft');
  return code ? <Banner tone="danger">{microsoftErrorMessage(code)}</Banner> : null;
}

/** Logotipo da Microsoft (cores oficiais), exigido pelas diretrizes de marca do botão. */
export function MicrosoftLogo({ size = 18 }: { size?: number }) {
  return <img src="/microsoft.svg" width={size} height={size} alt="" aria-hidden="true" />;
}

/** Pílula "Microsoft" da fileira das telas de acesso. */
export function MicrosoftButton({ label, ...flow }: RedirectSignIn & { label: string }) {
  const { busy, linkProps } = useRedirectSignIn('microsoft', flow);
  return (
    <a
      {...linkProps}
      aria-label={label}
      aria-busy={busy || undefined}
      title={label}
      className="access-social-tile access-social-tile--light"
    >
      <span className="access-social-tile-badge" aria-hidden>
        <MicrosoftLogo size={14} />
      </span>
      <span>Microsoft</span>
    </a>
  );
}
