import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { FeedbackProvider } from '@orvya/ui';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api, ApiError } from '@/lib/api';
import { resetOriginForTests } from '@/lib/origin';
import LoginPage from './LoginPage';
import { SignupPage } from './SignupPage';
import { ForgotPasswordPage, ResetPasswordPage } from './PasswordPages';
import { InvitePage } from './InvitePage';
import WelcomePage from './WelcomePage';

const mocks = vi.hoisted(() => ({
  refresh: vi.fn(),
  me: {
    sessionKind: 'APP',
    impersonation: null,
    user: {
      id: 'u1',
      name: 'Mariana Costa',
      email: 'mariana@example.com',
      welcomeOabPending: true,
      platformRole: 'NONE',
    },
    tenant: { id: 't1', name: 'Escritório de Mariana', readOnly: false, trialDaysLeft: 10 },
    membership: {
      userId: 'u1',
      profile: 'COORDINATOR',
      isAdmin: true,
      canAccessFinancial: true,
      canAccessHonoraries: true,
    },
    plan: { limits: { maxUsers: 5, monitoredLawsuits: 400 }, usage: { users: 1 } },
    features: {},
  },
}));
vi.mock('@/lib/auth', () => ({
  useRefreshMe: () => mocks.refresh,
  useMe: () => mocks.me,
  usePerms: () => ({ member: mocks.me.membership, can: () => true, feature: () => true, readOnly: false }),
}));

const clients: QueryClient[] = [];
const minutes = (value: number) => new Date(Date.now() + value * 60000).toISOString();
let settings: Record<string, unknown>;

beforeEach(() => {
  settings = {
    signupEnabled: true,
    googleLoginEnabled: false,
    offer: { trialEnabled: true, trialDays: 10, cardRequiredForTrial: false },
  };
  mocks.refresh.mockReset();
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/public/settings') return settings as never;
    if (url === '/auth/invite/convite')
      return {
        email: 'joao@example.com',
        name: 'João Pereira',
        tenantName: 'Costa Advogados',
        hasPassword: false,
        requiresGoogle: false,
      } as never;
    if (url === '/auth/invite/so-apple')
      return {
        email: 'ana@example.com',
        name: 'Ana Souza',
        tenantName: 'Costa Advogados',
        hasPassword: true,
        requiresGoogle: false,
        requiresApple: true,
      } as never;
    if (url === '/lawsuit-monitors/welcome-oab') return { search: null } as never;
    throw new Error(`GET sem simulação: ${url}`);
  });
  vi.spyOn(api, 'post').mockImplementation(async (url) => {
    if (url === '/auth/signup')
      return {
        token: 't'.repeat(43),
        email: 'mariana@example.com',
        phone: '45999991234',
        expiresAt: minutes(15),
        resendAt: minutes(1),
      } as never;
    if (url === '/auth/forgot-password')
      return { token: 'r'.repeat(43), expiresAt: minutes(60), resendAt: minutes(1) } as never;
    if (url === '/auth/signup/verify' || url === '/auth/login' || url === '/auth/accept-invite')
      return { redirectTo: '/app/workspace' } as never;
    return {} as never;
  });
  vi.spyOn(api, 'put').mockResolvedValue(undefined as never);
  vi.spyOn(api, 'del').mockResolvedValue(undefined as never);
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  clients.splice(0).forEach((client) => client.clear());
  vi.restoreAllMocks();
  resetOriginForTests();
});

function Destination() {
  const location = useLocation();
  return <p>Destino {location.pathname}</p>;
}

function open(entry: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <FeedbackProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
            <Route path="/invite/:token" element={<InvitePage />} />
            <Route path="/boas-vindas" element={<WelcomePage />} />
            <Route path="*" element={<Destination />} />
          </Routes>
        </MemoryRouter>
      </FeedbackProvider>
    </QueryClientProvider>,
  );
}

// Os campos obrigatórios das telas de acesso trazem o "*" no rótulo (modelo do Cloudflare, desde 17/12/2026): os rótulos
// são procurados pelo começo do texto.
const rejectField = (path: string, message: string) =>
  new ApiError(422, 'VALIDATION_ERROR', 'Revise os campos indicados.', { fieldErrors: [{ path, message }] });

it('entra pelo cartão sem o mural de notícias e mostra a recusa da API junto da senha', async () => {
  open('/login');
  const email = await screen.findByLabelText(/^E-mail/);
  expect(screen.queryByText(/Notícias/)).toBeNull();
  expect(await screen.findByRole('link', { name: 'crie uma conta' })).toBeTruthy();
  vi.mocked(api.post).mockRejectedValueOnce(
    new ApiError(401, 'INVALID_CREDENTIALS', 'E-mail ou senha inválidos.'),
  );
  // Só o e-mail no começo; a senha aparece quando ele fica correto.
  expect(email.getAttribute('autocomplete')).toBe('off');
  expect(screen.queryByLabelText(/^Senha/)).toBeNull();
  fireEvent.change(email, { target: { value: 'mariana@' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(await screen.findByText('Confira o e-mail digitado.')).toBeTruthy();
  expect(screen.queryByLabelText(/^Senha/)).toBeNull();
  fireEvent.change(email, { target: { value: 'mariana@example.com' } });
  fireEvent.change(screen.getByLabelText(/^Senha/), { target: { value: 'Senha@2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  expect((await screen.findByRole('alert')).textContent).toBe('E-mail ou senha inválidos.');
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
  await screen.findByText('Destino /app/workspace');
  expect(api.post).toHaveBeenLastCalledWith('/auth/login', {
    email: 'mariana@example.com',
    password: 'Senha@2026',
    remember: false,
  });
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
});

it('cria a conta em etapas e segue para a configuração inicial com a OAB do site', async () => {
  open('/signup?oab=12345&uf=pr');
  fireEvent.click(await screen.findByRole('button', { name: 'Continuar' }));
  expect(await screen.findByText('Conte pra gente o seu nome.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/^Como você se chama\?/), { target: { value: 'Mariana Costa' } });
  fireEvent.change(screen.getByLabelText(/^Qual é seu e-mail\?/), {
    target: { value: 'mariana@example.com' },
  });
  fireEvent.change(screen.getByLabelText(/^Qual seu celular com DDD\?/), {
    target: { value: '45999991234' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'De 51 a 150 processos' }));
  fireEvent.change(await screen.findByLabelText(/Crie uma senha/), { target: { value: 'Senha@2026' } });
  expect(screen.queryByRole('progressbar')).toBeNull();
  expect(screen.queryByText(/Última etapa/)).toBeNull();
  const submit = screen.getByRole('button', { name: 'Começar meu teste grátis' });
  fireEvent.click(submit);
  fireEvent.click(submit);
  await screen.findByRole('heading', { name: 'Confirme o seu e-mail' });
  expect(screen.queryByText(/^Etapa \d/)).toBeNull();
  expect(vi.mocked(api.post).mock.calls.filter(([url]) => url === '/auth/signup')).toEqual([
    [
      '/auth/signup',
      {
        name: 'Mariana Costa',
        email: 'mariana@example.com',
        phone: '45999991234',
        password: 'Senha@2026',
        processVolume: 'FROM_51_TO_150',
      },
      // Sem o Turnstile ligado no Super Admin, o cadastro vai sem o cabeçalho X-Turnstile-Token.
      undefined,
      {},
    ],
  ]);
  fireEvent.change(screen.getByLabelText(/Código recebido/), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar e entrar' }));
  // A configuração inicial começa pela OAB, já preenchida com a do site.
  await screen.findByRole('heading', { name: 'Traga seus processos e suas publicações' });
  expect(api.post).toHaveBeenCalledWith('/auth/signup/verify', { token: 't'.repeat(43), code: '123456' });
  expect(((await screen.findByLabelText(/Número da OAB/)) as HTMLInputElement).value).toBe('12345');
  expect((screen.getByLabelText(/^UF/) as HTMLSelectElement).value).toBe('PR');
});

it('e-mail com conta leva ao login com o endereço preenchido', async () => {
  vi.mocked(api.post).mockRejectedValueOnce(
    rejectField('email', 'Este e-mail já possui cadastro. Entre com sua senha.'),
  );
  open('/signup');
  fireEvent.change(await screen.findByLabelText(/^Como você se chama\?/), {
    target: { value: 'Mariana Costa' },
  });
  fireEvent.change(screen.getByLabelText(/^Qual é seu e-mail\?/), {
    target: { value: 'mariana@example.com' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Até 50 processos' }));
  fireEvent.change(await screen.findByLabelText(/Crie uma senha/), { target: { value: 'abc123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Começar meu teste grátis' }));
  await screen.findByRole('heading', { name: 'Esse e-mail já tem conta no Orvya' });
  fireEvent.click(screen.getByRole('link', { name: 'Entrar com este e-mail' }));
  expect(((await screen.findByLabelText(/^E-mail/)) as HTMLInputElement).value).toBe('mariana@example.com');
});

it('celular recusado pela API volta à etapa da identidade com o aviso', async () => {
  vi.mocked(api.post).mockRejectedValueOnce(
    rejectField('phone', 'Informe um celular válido com DDD, como (45) 99999-9999.'),
  );
  open('/signup');
  fireEvent.change(await screen.findByLabelText(/^Como você se chama\?/), {
    target: { value: 'Mariana Costa' },
  });
  fireEvent.change(screen.getByLabelText(/^Qual é seu e-mail\?/), {
    target: { value: 'mariana@example.com' },
  });
  fireEvent.change(screen.getByLabelText(/^Qual seu celular com DDD\?/), {
    target: { value: '45999991234' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Até 50 processos' }));
  fireEvent.change(await screen.findByLabelText(/Crie uma senha/), { target: { value: 'abc123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Começar meu teste grátis' }));
  expect(await screen.findByText('Informe um celular válido com DDD, como (45) 99999-9999.')).toBeTruthy();
  expect((screen.getByLabelText(/^Qual seu celular com DDD\?/) as HTMLInputElement).value).toBe(
    '(45) 99999-1234',
  );
});

it('celular em branco não vai no cadastro e o número digitado torto trava antes do envio', async () => {
  open('/signup');
  fireEvent.change(await screen.findByLabelText(/^Como você se chama\?/), {
    target: { value: 'Mariana Costa' },
  });
  fireEvent.change(screen.getByLabelText(/^Qual é seu e-mail\?/), {
    target: { value: 'mariana@example.com' },
  });
  fireEvent.change(screen.getByLabelText(/^Qual seu celular com DDD\?/), { target: { value: '45999' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(await screen.findByText('Informe um celular válido com DDD, como (45) 99999-9999.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/^Qual seu celular com DDD\?/), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Até 50 processos' }));
  fireEvent.change(await screen.findByLabelText(/Crie uma senha/), { target: { value: 'Senha@2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'Começar meu teste grátis' }));
  await screen.findByRole('heading', { name: 'Confirme o seu e-mail' });
  expect(api.post).toHaveBeenCalledWith(
    '/auth/signup',
    {
      name: 'Mariana Costa',
      email: 'mariana@example.com',
      password: 'Senha@2026',
      processVolume: 'UP_TO_50',
    },
    undefined,
    {},
  );
});

it('se a confirmação de humano falha, a tela explica, oferece o outro caminho e tenta de novo', async () => {
  settings = { ...settings, googleLoginEnabled: true, turnstileSiteKey: 'chave-do-site' };
  const script = () => document.head.querySelector('script[src*="challenges.cloudflare.com"]')!;
  const failed = () => screen.queryByText('Não foi possível confirmar que você é humano.');
  const waiting = () => screen.queryByText('Aguarde a confirmação de que você é humano.');
  const retry = () => fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  open('/signup');
  fireEvent.change(await screen.findByLabelText(/^Como você se chama\?/), {
    target: { value: 'Mariana Costa' },
  });
  fireEvent.change(screen.getByLabelText(/^Qual é seu e-mail\?/), {
    target: { value: 'mariana@example.com' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Até 50 processos' }));
  fireEvent.change(await screen.findByLabelText(/Crie uma senha/), { target: { value: 'Senha@2026' } });
  const submit = screen.getByRole('button', { name: 'Começar meu teste grátis' });
  fireEvent.click(submit);
  expect(waiting()).toBeTruthy();
  // Barrado por um bloqueador e, na segunda vez, baixado sem funcionar.
  for (const event of [fireEvent.error, fireEvent.load]) {
    event(script());
    await waitFor(() => expect(failed()).toBeTruthy());
    expect(screen.getByText(/volte ao começo e cadastre-se com o Google\.$/)).toBeTruthy();
    fireEvent.click(submit);
    expect(waiting()).toBeNull();
    retry();
    expect(failed()).toBeNull();
  }
  // Carregou, mas a própria confirmação deu erro.
  let options: Record<string, unknown> = {};
  const call = (name: string, ...args: unknown[]) => (options[name] as (...args: unknown[]) => void)(...args);
  window.turnstile = {
    render: (_box, given) => {
      options = given;
      return 'w1';
    },
    reset: vi.fn(() => call('callback', 'token-da-confirmacao')),
    remove: vi.fn(),
  };
  fireEvent.load(script());
  await waitFor(() => expect(options.sitekey).toBe('chave-do-site'));
  act(() => call('error-callback'));
  expect(failed()).toBeTruthy();
  retry();
  expect(failed()).toBeNull();
  expect(waiting()).toBeNull();
  fireEvent.click(submit);
  await screen.findByRole('heading', { name: 'Confirme o seu e-mail' });
  expect(vi.mocked(api.post).mock.calls.filter(([url]) => url === '/auth/signup')).toEqual([
    ['/auth/signup', expect.anything(), undefined, { headers: { 'X-Turnstile-Token': 'token-da-confirmacao' } }],
  ]);
  delete window.turnstile;
});

/** Cadastro por e-mail que ficou esperando o código nesta aba. */
const keepWaitingSignup = (deadlines: { expiresAt?: string; resendAt?: string } = {}) =>
  sessionStorage.setItem(
    'orvya.signup.verification',
    JSON.stringify({
      token: 't'.repeat(43),
      email: 'antigo@example.com',
      expiresAt: minutes(15),
      resendAt: minutes(1),
      ...deadlines,
    }),
  );

it.each(['google', 'microsoft', 'apple'])(
  'quem volta do provedor (%s) segue por ele, mesmo com um código por e-mail esperando',
  async (provider) => {
    keepWaitingSignup();
    const get = vi.mocked(api.get).getMockImplementation()!;
    vi.mocked(api.get).mockImplementation(async (url, ...rest) =>
      url === `/auth/${provider}/signup`
        ? ({ email: 'mariana@example.com', name: 'Mariana Costa' } as never)
        : get(url, ...rest),
    );
    open(`/signup?${provider}=1&aviso=sem-conta`);
    expect(await screen.findByText('mariana@example.com')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Confirme o seu e-mail' })).toBeNull();
    // Outro e-mail recomeça o cadastro, sem voltar ao código antigo.
    fireEvent.click(screen.getByRole('link', { name: 'Usar outro e-mail' }));
    expect(await screen.findByLabelText(/^Qual é seu e-mail\?/)).toBeTruthy();
    expect(sessionStorage.getItem('orvya.signup.verification')).toBeNull();
  },
);

it('se o provedor não der certo, voltar ao cadastro continua no código que estava esperando', async () => {
  keepWaitingSignup();
  open('/signup?google=1');
  fireEvent.click(await screen.findByRole('link', { name: 'Voltar ao cadastro' }));
  expect(await screen.findByRole('heading', { name: 'Confirme o seu e-mail' })).toBeTruthy();
  expect(screen.getByText('antigo@example.com')).toBeTruthy();
});

it.each([-120, 120])(
  'com o relógio do aparelho errado (%i min), o código vale e o reenvio conta um minuto',
  async (skew) => {
    vi.mocked(api.post).mockImplementation(async (url) => {
      const server = Date.now() + skew * 60_000;
      const at = (value: number) => new Date(server + value * 60_000).toISOString();
      return {
        token: 'n'.repeat(43),
        email: 'antigo@example.com',
        now: at(0),
        resendAt: at(1),
        expiresAt: at(url === '/auth/forgot-password' ? 60 : 15),
      } as never;
    });
    keepWaitingSignup({ resendAt: minutes(-1) });
    open('/signup');
    fireEvent.click(await screen.findByRole('button', { name: 'Reenviar código' }));
    expect(await screen.findByRole('button', { name: /^Reenviar em (5\d|6[01]) s$/ })).toBeTruthy();
    expect(screen.getByText('O código vale por 15 minutos.')).toBeTruthy();
    cleanup();
    open('/forgot-password');
    fireEvent.change(await screen.findByLabelText(/^E-mail/), { target: { value: 'mariana@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar código por e-mail' }));
    expect(await screen.findByRole('button', { name: /^Reenviar em (5\d|60) s$/ })).toBeTruthy();
    expect(screen.getByText('O código vale por 1 hora.')).toBeTruthy();
  },
);

it('código vencido pela conta da tela ainda vai ao servidor, que é quem recusa', async () => {
  keepWaitingSignup({ expiresAt: minutes(-1) });
  open('/signup');
  expect(await screen.findByText('O código venceu. Peça outro abaixo.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Código recebido/), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar e entrar' }));
  await screen.findByRole('heading', { name: 'Traga seus processos e suas publicações' });
  expect(api.post).toHaveBeenCalledWith('/auth/signup/verify', { token: 't'.repeat(43), code: '123456' });
  cleanup();
  vi.mocked(api.post).mockResolvedValueOnce({
    token: 'r'.repeat(43),
    expiresAt: minutes(-1),
    resendAt: minutes(1),
  } as never);
  open('/forgot-password');
  fireEvent.change(await screen.findByLabelText(/^E-mail/), { target: { value: 'mariana@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código por e-mail' }));
  expect(await screen.findByText('O código venceu. Peça outro abaixo.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Código recebido/), { target: { value: '654321' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(await screen.findByLabelText(/Nova senha/)).toBeTruthy();
});

it('o rodapé do acesso não consulta nem anuncia a situação dos tribunais', async () => {
  open('/login');
  expect(await screen.findByText(/Todos os direitos reservados/)).toBeTruthy();
  expect(vi.mocked(api.get).mock.calls.map(([url]) => url)).not.toContain('/public/status');
});

it('Microsoft aparece no login e no cadastro só com o aplicativo configurado', async () => {
  settings = { ...settings, googleLoginEnabled: true };
  open('/login');
  expect(await screen.findByRole('link', { name: 'Continuar com o Google' })).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Continuar com a Microsoft' })).toBeNull();
  cleanup();
  settings = { ...settings, microsoftLoginEnabled: true };
  open('/login?erroMicrosoft=email-nao-verificado');
  const button = await screen.findByRole('link', { name: 'Continuar com a Microsoft' });
  expect(button.getAttribute('href')).toContain('/api/v1/auth/microsoft/start?purpose=LOGIN');
  expect(screen.getByText(/A Microsoft não confirmou o e-mail desta conta/)).toBeTruthy();
  cleanup();
  open('/signup');
  const signup = await screen.findByRole('link', { name: 'Cadastrar com a Microsoft' });
  expect(signup.getAttribute('href')).toContain('purpose=SIGNUP');
});

it.each([
  ['/login', 'Continuar com o Google'],
  ['/signup', 'Cadastrar com a Microsoft'],
])('em %s, quem desiste no provedor e volta pelo navegador pode clicar de novo', async (path, name) => {
  settings = { ...settings, googleLoginEnabled: true, microsoftLoginEnabled: true };
  open(path);
  const button = await screen.findByRole('link', { name });
  fireEvent.click(button);
  expect(button.getAttribute('aria-disabled')).toBe('true');
  // O navegador devolve a página da memória, como ela estava na saída.
  fireEvent(window, Object.assign(new Event('pageshow'), { persisted: true }));
  expect(button.getAttribute('aria-disabled')).toBeNull();
  fireEvent.click(button);
  expect(button.getAttribute('aria-disabled')).toBe('true');
});

it.each(['/login', '/signup', '/forgot-password'])(
  '%s não traz redes sociais nem a imagem ao lado',
  async (path) => {
    open(path);
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /^Orvya no / })).toBeNull();
    expect(screen.queryByRole('complementary')).toBeNull();
  },
);

it('no login, o aviso dos Termos fica no pé da página, fora do cartão', async () => {
  open('/login');
  const terms = await screen.findByRole('link', { name: 'Termos de Uso' });
  expect(terms.closest('p')!.textContent).toBe(
    'Ao acessar, você aceita os Termos de Uso e a Política de Privacidade do Orvya.',
  );
  expect(terms.closest('.access-card')).toBeNull();
  expect(terms.closest('main')).toBeNull();
});

it('cadastro desligado mostra o aviso e o caminho do login', async () => {
  settings = { ...settings, signupEnabled: false };
  open('/signup');
  expect(await screen.findByRole('heading', { name: 'Cadastro indisponível no momento' })).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Ir para o login' })).toBeTruthy();
});

it('recupera a senha em três etapas e cria a nova senha pelo link do e-mail', async () => {
  open('/forgot-password');
  fireEvent.change(await screen.findByLabelText(/^E-mail/), { target: { value: 'mariana@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar código por e-mail' }));
  await screen.findByRole('heading', { name: 'Digite o código' });
  fireEvent.change(screen.getByLabelText(/Código recebido/), { target: { value: '654321' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  fireEvent.change(await screen.findByLabelText(/Nova senha/), { target: { value: 'nova-senha' } });
  fireEvent.change(screen.getByLabelText(/Confirmar senha/), { target: { value: 'outra-senha' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
  expect(await screen.findByText('As senhas não conferem.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Confirmar senha/), { target: { value: 'nova-senha' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
  expect(((await screen.findByLabelText(/^E-mail/)) as HTMLInputElement).value).toBe('mariana@example.com');
  // A senha nova troca o link da agenda assinada em outro calendário: a pessoa precisa saber que ela parou.
  expect(await screen.findByText(/copie o novo link em Meu perfil › Agenda/)).toBeTruthy();
  expect(api.post).toHaveBeenCalledWith('/auth/reset-password/code', {
    token: 'r'.repeat(43),
    code: '654321',
    password: 'nova-senha',
  });
  cleanup();
  open('/reset-password/token-do-link');
  fireEvent.change(await screen.findByLabelText(/Nova senha/), { target: { value: 'curta' } });
  fireEvent.click(screen.getByRole('button', { name: 'Salvar senha' }));
  expect(await screen.findByText('A senha deve ter pelo menos 6 caracteres.')).toBeTruthy();
  expect(api.post).not.toHaveBeenCalledWith('/auth/reset-password', expect.anything());
});

it('aceita o convite com nome e senha', async () => {
  open('/invite/convite');
  expect(await screen.findByRole('heading', { name: 'Bem-vindo(a) ao Costa Advogados' })).toBeTruthy();
  expect(screen.getByText('joao@example.com')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Crie uma senha/), { target: { value: 'curta' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aceitar convite' }));
  expect(await screen.findByText('A senha deve ter pelo menos 6 caracteres.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Crie uma senha/), { target: { value: 'Senha@2026' } });
  fireEvent.change(screen.getByLabelText(/Confirmar senha/), { target: { value: 'Senha@2026' } });
  fireEvent.click(screen.getByRole('button', { name: 'Aceitar convite' }));
  await screen.findByText('Destino /app/workspace');
  expect(api.post).toHaveBeenCalledWith('/auth/accept-invite', {
    token: 'convite',
    name: 'João Pereira',
    password: 'Senha@2026',
  });
});

it('convite de conta só da Apple manda definir a senha por e-mail em vez de pedir uma que não existe', async () => {
  open('/invite/so-apple');
  expect(await screen.findByText(/Esta conta entra pela Apple e ainda não tem senha/)).toBeTruthy();
  expect(screen.queryByLabelText(/Sua senha do Orvya/)).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: 'Defina uma senha por e-mail' }));
  expect(await screen.findByLabelText(/E-mail/)).toHaveProperty('value', 'ana@example.com');
});

it('configuração inicial: OAB conferida antes da busca, objetivo, convite e o atalho do objetivo', async () => {
  open('/boas-vindas');
  fireEvent.click(await screen.findByRole('button', { name: 'Buscar meus processos' }));
  expect(await screen.findByText('Informe o número da OAB (ex.: 123456 ou 123456A).')).toBeTruthy();
  expect(screen.getByText('Selecione o estado.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Número da OAB/), { target: { value: '12345' } });
  fireEvent.change(screen.getByLabelText(/^UF/), { target: { value: 'PR' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar meus processos' }));
  await screen.findByRole('heading', { name: 'Está tudo certo com estes dados?' });
  expect(screen.getByText('OAB 12345/PR')).toBeTruthy();
  expect(api.post).not.toHaveBeenCalledWith('/lawsuit-monitors/welcome-oab', expect.anything());
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar e buscar' }));
  const goal = await screen.findByRole('radio', { name: /Receber as publicações/ }, { timeout: 4000 });
  expect(api.post).toHaveBeenCalledWith('/lawsuit-monitors/welcome-oab', { oabNumber: '12345', oabUf: 'PR' });
  expect(screen.getByRole('button', { name: 'Continuar' })).toHaveProperty('disabled', true);
  fireEvent.click(goal);
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  await screen.findByRole('heading', { name: 'Ótima escolha!' });
  expect(api.put).toHaveBeenCalledWith('/me/signup-goal', { goal: 'PUBLICATIONS' });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  await screen.findByRole('heading', { name: 'Traga a sua equipe para o Orvya' });
  fireEvent.change(screen.getByLabelText(/^Nome/), { target: { value: 'João Pereira' } });
  fireEvent.change(screen.getByLabelText(/^E-mail/), { target: { value: 'joao@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Enviar convite' }));
  await screen.findByRole('heading', { name: 'Seu Orvya está pronto para usar' });
  expect(api.post).toHaveBeenCalledWith('/office/members', {
    name: 'João Pereira',
    email: 'joao@example.com',
    profile: 'COLLABORATOR',
    isAdmin: false,
    canAccessFinancial: false,
    canAccessHonoraries: false,
  });
  expect(screen.getByText(/Estamos buscando os processos da/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Abrir Publicações' }));
  await screen.findByText('Destino /app/publications');
});

it('configuração inicial: a tela final diz que a busca terminou em parte, com o motivo', async () => {
  const errorMessage = 'Uma das fontes não terminou a consulta, e a lista pode estar incompleta.';
  const search = { id: 'search', status: 'LINKED', pending: false, found: 2, imported: 2 };
  const get = vi.mocked(api.get).getMockImplementation()!;
  vi.mocked(api.get).mockImplementation(async (url, ...rest) =>
    url === '/lawsuit-monitors/welcome-oab'
      ? ({ search: { ...search, errorCode: 'SEARCH_PARTIAL', errorMessage } } as never)
      : get(url, ...rest),
  );
  open('/boas-vindas');
  fireEvent.change(await screen.findByLabelText(/Número da OAB/), { target: { value: '12345' } });
  fireEvent.change(screen.getByLabelText(/^UF/), { target: { value: 'PR' } });
  fireEvent.click(screen.getByRole('button', { name: 'Buscar meus processos' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Confirmar e buscar' }));
  fireEvent.click(await screen.findByRole('radio', { name: /Receber as publicações/ }, { timeout: 4000 }));
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  await screen.findByRole('heading', { name: 'Ótima escolha!' });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Continuar sem convidar' }));
  await screen.findByText(/Busca concluída em parte:/);
  expect(screen.getByText(new RegExp(errorMessage))).toBeTruthy();
});

it('configuração inicial: "Não tenho OAB" encerra o lembrete e segue para o objetivo e a equipe', async () => {
  open('/boas-vindas');
  fireEvent.click(await screen.findByRole('button', { name: 'Não tenho OAB' }));
  fireEvent.click(await screen.findByRole('radio', { name: /Organizar o financeiro/ }));
  expect(api.del).toHaveBeenCalledWith('/lawsuit-monitors/welcome-oab');
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  await screen.findByRole('heading', { name: 'Ótima escolha!' });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
  await screen.findByRole('heading', { name: 'Traga a sua equipe para o Orvya' });
  fireEvent.click(screen.getByRole('button', { name: 'Continuar sem convidar' }));
  await screen.findByRole('heading', { name: 'Seu Orvya está pronto para usar' });
  expect(screen.getByText(/você monitora até/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Abrir o Financeiro' })).toBeTruthy();
});
