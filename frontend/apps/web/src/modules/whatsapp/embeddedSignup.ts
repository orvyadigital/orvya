/**
 * Cadastro incorporado da Meta: a janela em que o escritório escolhe o número. O navegador recebe só um código de uso
 * único, que vale poucos minutos e que o servidor troca pelo acesso; nenhum segredo passa por aqui.
 */
interface FacebookSdk {
  init(options: Record<string, unknown>): void;
  login(
    callback: (response: { authResponse?: { code?: string } | null }) => void,
    options: Record<string, unknown>,
  ): void;
}

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

export interface SignupApp {
  appId: string;
  configId: string;
  version: string;
}

export interface SignupResult {
  code: string;
  phoneNumberId?: string;
  wabaId?: string;
  businessId?: string;
}

const SDK = 'https://connect.facebook.net/pt_BR/sdk.js';
/** Tempo para o aviso da janela chegar depois do código: os dois vêm por caminhos diferentes. */
const DATA_WAIT_MS = 2500;
/** Prazo para o componente completo chegar; depois dele a tela oferece tentar de novo. */
const SDK_WAIT_MS = 15_000;
let loading: Promise<FacebookSdk> | null = null;

/**
 * Ambiente de teste sem o aplicativo da Meta: com `VITE_SIMULAR_WHATSAPP=1` no servidor de desenvolvimento, a janela não abre e
 * o código vem pronto, para a API simulada. No build de produção (`import.meta.env.DEV` falso) fica sempre desligado.
 */
const SIMULATED: FacebookSdk | null =
  import.meta.env.DEV && import.meta.env.VITE_SIMULAR_WHATSAPP === '1'
    ? {
        init: () => undefined,
        login: (callback, options) => {
          const phone = 'features' in ((options.extras as object | undefined) ?? {});
          const code = phone ? 'simulado-coexistencia' : 'simulado-cloud';
          setTimeout(() => callback({ authResponse: { code } }), 1000);
        },
      }
    : null;

/**
 * Baixa o componente da Meta só na tela de conexão, antes do clique: o navegador bloqueia a janela que abre com atraso.
 *
 * O arquivo é um carregador: quando ele termina, `window.FB` ainda é um objeto provisório, trocado por outro assim que o
 * componente completo chega. Um `login` no provisório se perde, sem janela e sem erro. Por isso a espera é pelo aviso
 * `fbAsyncInit`, e não pelo `onload`.
 */
export function loadSdk(app: SignupApp): Promise<FacebookSdk> {
  if (SIMULATED) return Promise.resolve(SIMULATED);
  loading ??= new Promise<FacebookSdk>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('SDK não respondeu')), SDK_WAIT_MS);
    window.fbAsyncInit = () => {
      clearTimeout(timer);
      if (window.FB) resolve(window.FB);
      else reject(new Error('SDK vazio'));
    };
    const script = document.createElement('script');
    script.src = SDK;
    script.async = true;
    script.crossOrigin = 'anonymous';
    script.onerror = () => {
      clearTimeout(timer);
      reject(new Error('SDK bloqueado'));
    };
    document.head.appendChild(script);
  })
    .then((fb) => {
      fb.init({
        appId: app.appId,
        version: app.version,
        xfbml: false,
        cookie: false,
        autoLogAppEvents: false,
      });
      return fb;
    })
    .catch((e: unknown) => {
      // Bloqueador de anúncios ou rede: a próxima tentativa baixa de novo. O carregador não faz nada se `FB` já existir.
      loading = null;
      delete window.FB;
      delete window.fbAsyncInit;
      throw e;
    });
  return loading;
}

/** Só a janela da Meta manda os dados do número; mensagem de qualquer outra origem é ignorada. */
export function isMetaOrigin(origin: string): boolean {
  try {
    const { protocol, hostname } = new URL(origin);
    return protocol === 'https:' && (hostname === 'facebook.com' || hostname.endsWith('.facebook.com'));
  } catch {
    return false;
  }
}

type SessionInfo = Pick<SignupResult, 'phoneNumberId' | 'wabaId' | 'businessId'>;

const text = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : undefined);

/** Aviso `WA_EMBEDDED_SIGNUP` da janela: o número escolhido, a desistência ou a falha. */
export function readSession(raw: unknown): { info: SessionInfo } | { failed: string | null } | null {
  let message: unknown = raw;
  if (typeof raw === 'string') {
    try {
      message = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!message || typeof message !== 'object') return null;
  const m = message as { type?: unknown; event?: unknown; data?: Record<string, unknown> };
  if (m.type !== 'WA_EMBEDDED_SIGNUP') return null;
  const data = m.data ?? {};
  if (m.event === 'CANCEL' || m.event === 'ERROR') return { failed: text(data.error_message) ?? null };
  if (typeof m.event !== 'string' || !m.event.startsWith('FINISH')) return null;
  const accounts = data.messaging_account_ids ?? data.waba_ids;
  return {
    info: {
      phoneNumberId: text(data.phone_number_id),
      wabaId: text(data.waba_id) ?? (Array.isArray(accounts) ? text(accounts[0]) : undefined),
      businessId: text(data.business_id),
    },
  };
}

/**
 * Abre a janela da Meta. Devolve `null` quando a pessoa desiste, na janela ou pelo `signal`: se o navegador não abrir a
 * janela, a Meta não avisa, e a tela precisa de uma saída. Precisa ser chamada direto no clique.
 */
export function openSignup(
  fb: FacebookSdk,
  app: SignupApp,
  coexistence: boolean,
  signal?: AbortSignal,
): Promise<SignupResult | null> {
  return new Promise((resolve, reject) => {
    let info: SessionInfo | null = null;
    let failure: string | null = null;
    let arrived: (() => void) | null = null;
    const listen = (event: MessageEvent) => {
      if (!isMetaOrigin(event.origin)) return;
      const session = readSession(event.data);
      if (!session) return;
      if ('info' in session) info = session.info;
      else failure = session.failed;
      arrived?.();
    };
    window.addEventListener('message', listen);
    signal?.addEventListener('abort', () => {
      window.removeEventListener('message', listen);
      resolve(null);
    });
    const finish = (code: string) => {
      const done = () => {
        clearTimeout(timer);
        window.removeEventListener('message', listen);
        // Sem o aviso, o servidor descobre o número pela própria autorização.
        resolve({ code, ...(info ?? {}) });
      };
      const timer = setTimeout(done, DATA_WAIT_MS);
      if (info) done();
      else arrived = done;
    };
    try {
      fb.login(
        (response) => {
          const code = response.authResponse?.code;
          if (code) return finish(code);
          window.removeEventListener('message', listen);
          if (failure) reject(new Error(failure));
          else resolve(null);
        },
        {
          config_id: app.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: {
            version: 'v5',
            ...(coexistence ? { features: [{ name: 'whatsapp_business_app_onboarding' }] } : {}),
          },
        },
      );
    } catch (e) {
      window.removeEventListener('message', listen);
      reject(e instanceof Error ? e : new Error('Janela não abriu'));
    }
  });
}
