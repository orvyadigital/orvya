import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { email as emailSchema, loginSchema } from '@orvya/shared';
import { Banner, Button, Checkbox, Field, PasswordInput, TextInput } from '@orvya/ui';
import { FieldError } from '@orvya/ui/shadcn/field';
import { api, ApiError } from '@/lib/api';
import { useRefreshMe } from '@/lib/auth';
import { captureOrigin } from '@/lib/origin';
import { GoogleButton, GoogleErrorBanner } from '@/components/GoogleSignIn';
import { MicrosoftButton, MicrosoftErrorBanner } from '@/components/MicrosoftSignIn';
import { AppleSignInButton } from '@/components/AppleSignInButton';
import { AccessAlt, AccessCard, AccessConsent, AccessHeading, AccessOr, AccessPage } from './AccessFrame';
import { forgetLastEmail, readLastLogin, rememberLastLogin } from './lastLogin';
import { useAccessPreview } from './accessPreview';
import { carriedEmail, safeNext, useAccessSettings } from './accessData';

type Problems = { email?: string; password?: string; form?: string };

/**
 * Entrar: primeiro só o e-mail; com ele em formato válido, aparecem a senha, "Manter conectado" e a recuperação da
 * senha (31/12/2026, pedido do dono). A tela não diz se o e-mail tem conta. Quando ligado no Super Admin,
 * o Google e a Microsoft e, com o Services ID configurado, a Apple (só contas já ligadas ao ID Apple). O cadastro fica no
 * "Ou crie uma conta", abaixo do título. Sem o mural de notícias.
 */
export default function LoginPage() {
  // Quem chega pelo "Entrar" de um anúncio e cria a conta pelo Google leva a origem do acesso (lib/origin).
  captureOrigin();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const refresh = useRefreshMe();
  const settings = useAccessSettings();
  // Prévia do Super Admin (Telas de acesso): nada vai para a API e os links passam para a tela seguinte da prévia.
  const preview = useAccessPreview();
  // Links de acesso antigos, enviados por e-mail: o segredo sai do endereço (não fica no histórico nem no Referer).
  useEffect(() => {
    if (new URLSearchParams(location.hash.slice(1)).has('access'))
      navigate(`${location.pathname}${location.search}`, { replace: true });
  }, [location.hash, location.pathname, location.search, navigate]);
  // Quem volta do cadastro ou da recuperação de senha já traz o e-mail: o foco vai direto para a senha.
  const [arrivedEmail] = useState(() => carriedEmail(location.state));
  // Último jeito de entrar neste aparelho: marca "Usado da última vez" e, com o e-mail guardado, "Continuar como".
  const [last, setLast] = useState(() => (preview ? null : readLastLogin()));
  const knownEmail = !arrivedEmail && last?.method === 'password' ? (last.email ?? '') : '';
  const [email, setEmail] = useState(arrivedEmail || knownEmail);
  const [asKnown, setAsKnown] = useState(!!knownEmail);
  // A senha aparece quando o e-mail fica correto e não some mais enquanto a pessoa o corrige.
  const [askPassword, setAskPassword] = useState(!!email);
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<Problems>({});
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || preview) return;
    if (emailSchema.safeParse(email).success) {
      setAskPassword(true);
      // Enter no e-mail (ou "Continuar") sem a senha digitada: segue para ela, sem acusar erro.
      if (!password && (!askPassword || document.activeElement === emailInput.current)) {
        setTimeout(() => passwordInput.current?.focus());
        return;
      }
    }
    const parsed = loginSchema.safeParse({ email, password, remember });
    if (!parsed.success) {
      const fields = new Set(parsed.error.issues.map((issue) => issue.path[0]));
      setProblems({
        email: fields.has('email')
          ? email.trim()
            ? 'Confira o e-mail digitado.'
            : 'Informe seu e-mail.'
          : undefined,
        password: askPassword && fields.has('password') ? 'Informe sua senha.' : undefined,
      });
      (fields.has('email') ? emailInput : passwordInput).current?.focus();
      return;
    }
    setBusy(true);
    setProblems({});
    try {
      const result = await api.post<{ redirectTo: string }>('/auth/login', parsed.data);
      rememberLastLogin('password', remember ? parsed.data.email : undefined);
      await refresh();
      navigate(safeNext(params.get('next'), result.redirectTo), { replace: true });
    } catch (error) {
      setProblems({
        form: error instanceof ApiError ? error.message : 'Não conseguimos entrar agora. Tente de novo.',
      });
      passwordInput.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <AccessPage>
      <AccessCard labelledBy="login-title">
        <AccessHeading
          id="login-title"
          title="Entrar"
          large
          alt={
            settings.data?.signupEnabled && (
              <AccessAlt to="/signup" onClick={() => preview?.go('signup-identity')}>
                crie uma conta
              </AccessAlt>
            )
          }
        />
        {params.get('expired') && (
          <Banner tone="warning">Sua sessão terminou. Entre de novo para continuar de onde parou.</Banner>
        )}
        {params.get('signup') === 'confirmed' && (
          <Banner tone="success">Cadastro confirmado. Agora é só entrar.</Banner>
        )}
        <GoogleErrorBanner />
        <MicrosoftErrorBanner />
        {(settings.data?.googleLoginEnabled ||
          settings.data?.microsoftLoginEnabled ||
          settings.data?.appleLoginEnabled) && (
          <>
            {/* Os provedores lado a lado, antes do e-mail. */}
            <div className="access-social">
              {settings.data?.googleLoginEnabled && (
                <LastUsed when={last?.method === 'google'}>
                  <GoogleButton
                    tile
                    label="Continuar com o Google"
                    next={params.get('next') || '/app'}
                    remember={remember}
                    onStart={() => rememberLastLogin('google')}
                  />
                </LastUsed>
              )}
              {settings.data?.microsoftLoginEnabled && (
                <LastUsed when={last?.method === 'microsoft'}>
                  <MicrosoftButton
                    label="Continuar com a Microsoft"
                    next={params.get('next') || '/app'}
                    remember={remember}
                    onStart={() => rememberLastLogin('microsoft')}
                  />
                </LastUsed>
              )}
              {settings.data?.appleLoginEnabled && (
                <LastUsed when={last?.method === 'apple'}>
                  <AppleSignInButton
                    tile
                    remember={remember}
                    onSignedIn={(redirectTo) => {
                      rememberLastLogin('apple');
                      navigate(safeNext(params.get('next'), redirectTo), { replace: true });
                    }}
                  />
                </LastUsed>
              )}
            </div>
            <AccessOr />
          </>
        )}
        <form noValidate onSubmit={submit} aria-labelledby="login-title" className="flex flex-col gap-5">
          {asKnown ? (
            <div className="access-account">
              <span className="access-account-avatar" aria-hidden>
                {email.charAt(0).toUpperCase()}
              </span>
              <span className="access-account-text">
                <small>Continuar como</small>
                <strong>{email}</strong>
              </span>
              <Button
                variant="link"
                size="inline"
                onClick={() => {
                  forgetLastEmail();
                  setLast(readLastLogin());
                  setAsKnown(false);
                  setAskPassword(false);
                  setPassword('');
                  setEmail('');
                  setTimeout(() => emailInput.current?.focus());
                }}
              >
                Trocar
              </Button>
            </div>
          ) : (
            <Field htmlFor="email" label="E-mail" required error={problems.email}>
              <TextInput
                ref={emailInput}
                id="email"
                type="email"
                // Sem preenchimento automático do navegador (31/12/2026, pedido do dono).
                autoComplete="off"
                placeholder="voce@escritorio.com.br"
                value={email}
                disabled={busy}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (emailSchema.safeParse(event.target.value).success) setAskPassword(true);
                  setProblems((current) => ({ ...current, email: undefined, form: undefined }));
                }}
              />
            </Field>
          )}
          {askPassword && (
            <div className="access-password">
              <Field htmlFor="password" label="Senha" required error={problems.password}>
                <PasswordInput
                  ref={passwordInput}
                  id="password"
                  autoComplete="current-password"
                  autoFocus={!!arrivedEmail || asKnown}
                  value={password}
                  disabled={busy}
                  invalid={!!problems.form || undefined}
                  aria-describedby={problems.form ? 'login-problem' : undefined}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setProblems((current) => ({ ...current, password: undefined, form: undefined }));
                  }}
                />
              </Field>
            </div>
          )}
          {problems.form && (
            <FieldError id="login-problem" role="alert">
              {problems.form}
            </FieldError>
          )}
          {askPassword && (
            <div className="access-row">
              <Checkbox
                id="remember"
                label="Manter conectado"
                checked={remember}
                disabled={busy}
                onCheckedChange={(checked) => setRemember(checked === true)}
              />
              <p className="access-help">
                <Link to="/forgot-password" state={{ email }} onClick={() => preview?.go('forgot-email')}>
                  Esqueceu a senha?
                </Link>
              </p>
            </div>
          )}
          <Button type="submit" size="lg" block loading={busy}>
            {askPassword ? 'Entrar' : 'Continuar'}
          </Button>
        </form>
        <AccessConsent action="Ao acessar" />
      </AccessCard>
    </AccessPage>
  );
}

/** Selo "Usado da última vez" no canto do botão do jeito de entrar usado antes neste aparelho. */
function LastUsed({ when, children }: { when: boolean; children: ReactNode }) {
  if (!when) return <>{children}</>;
  return (
    <div className="access-last-used">
      {children}
      <span className="access-last-used-badge">Usado da última vez</span>
    </div>
  );
}
