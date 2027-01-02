import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { Banner, Button, Field, Modal, ModalActions, PasswordInput, TextInput, useToast } from '@orvya/ui';
import { ApiError, api, errorMessage } from '@/lib/api';
import { unanswered } from '@/modules/odsign/api';
import { useSaPerms } from '../ui';
import { odsPath } from './paths';

// Conversa das telas com o ODSign, sempre pelo servidor do Orvya (docs/modulos/console-odsign.md).

const BASE = '/superadmin/odsign';
export const ODS_KEY = ['ods'] as const;

export interface OdsConnection {
  state: 'off' | 'sign-in' | 'on' | 'error';
  url: string;
  keyId: string | null;
  person: { name: string; email: string } | null;
  /** Módulos do Superadmin do ODSign que a pessoa tem (accounts, users, billing, plans, integrations, system, team). */
  modules: string[];
  /** Versão do ODSign no ar; nula enquanto a pessoa não entrou ou num ODSign que ainda não a informa. */
  version?: string | null;
  message: string | null;
}
export type OdsModule = 'accounts' | 'users' | 'billing' | 'plans' | 'integrations' | 'system' | 'team';

export const useOdsConnection = (enabled = true) =>
  useQuery({
    queryKey: [...ODS_KEY, 'connection'],
    queryFn: ({ signal }) => api.get<OdsConnection>(BASE, undefined, { signal }),
    staleTime: 60_000,
    // Sem resposta, confere de novo sozinha: a tela sai do aviso quando o ODSign volta.
    refetchInterval: (q) => (q.state.status === 'error' || q.state.data?.state === 'error' ? 60_000 : false),
    enabled,
  });

/** A ligação mudou (entrou, trocou a chave ou desligou): o que já foi lido do ODSign sai da tela e é pedido de novo. */
export function useSetOdsConnection() {
  const client = useQueryClient();
  return useCallback(
    (view: OdsConnection) => {
      client.removeQueries({ queryKey: ODS_KEY, predicate: (q) => q.queryKey[1] !== 'connection' });
      client.setQueryData([...ODS_KEY, 'connection'], view);
    },
    [client],
  );
}

/** Caminho da API para uma rota do Superadmin do ODSign (ex.: `/contas/12`). */
export const odsData = (path: string) => `${BASE}/data${path}`;

export type OdsQuery = Record<string, string | number | boolean | null | undefined>;

/** Lista paginada como o ODSign entrega. */
export interface OdsPage<T> {
  data: T[];
  meta: { current_page: number; last_page: number; total: number; per_page: number };
}

/** Uma página do Superadmin do ODSign, como dados: as `props` dela. */
export function useOdsPage<P extends object>(
  path: string,
  query?: OdsQuery,
  options: { enabled?: boolean; refetchInterval?: number | false } = {},
) {
  return useQuery<object>({
    queryKey: [...ODS_KEY, 'page', path, query ?? {}],
    queryFn: ({ signal }) =>
      api.get<{ props: object }>(odsData(path), query, { signal }).then((r) => r.props),
    // Filtrar ou paginar mantém a lista na tela; outra página (outra conta) começa do zero.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === path ? previous : undefined,
    ...options,
  }) as UseQueryResult<P>;
}

/** Rota do ODSign que já responde JSON (buscas, situação da VPS, filas…). */
export function useOdsJson<T>(
  path: string,
  query?: OdsQuery,
  options: { enabled?: boolean; refetchInterval?: number | false } = {},
) {
  return useQuery({
    queryKey: [...ODS_KEY, 'json', path, query ?? {}],
    queryFn: ({ signal }) => api.get<T>(odsData(path), query, { signal }),
    ...options,
  });
}

export interface OdsResult {
  ok: boolean;
  message: string | null;
  /** O que a tela do ODSign receberia além do aviso (ex.: `sealReport`, `template`). */
  flash: Record<string, unknown>;
  redirect: string | null;
  /** Endereço de outro site para onde a pessoa segue (a tela da Meta, por exemplo). */
  location?: string | null;
}

interface Asks {
  method: string;
  email: string;
  phone: string | null;
}
type ConfirmIdentity = (asks: Asks) => Promise<boolean>;
const ConfirmContext = createContext<ConfirmIdentity | null>(null);

/** "Confirme que é você": a senha ou o código da conta do ODSign, pedidos antes de uma ação sensível. */
export function OdsConfirmProvider({ children }: { children: ReactNode }) {
  const [asks, setAsks] = useState<Asks | null>(null);
  const resolve = useRef<((ok: boolean) => void) | null>(null);
  const confirm = useCallback<ConfirmIdentity>(
    (next) =>
      new Promise((done) => {
        resolve.current?.(false);
        resolve.current = done;
        setAsks(next);
      }),
    [],
  );
  const close = (ok: boolean) => {
    resolve.current?.(ok);
    resolve.current = null;
    setAsks(null);
  };
  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {asks && <ConfirmIdentityModal asks={asks} onClose={close} />}
    </ConfirmContext.Provider>
  );
}

function ConfirmIdentityModal({ asks, onClose }: { asks: Asks; onClose: (ok: boolean) => void }) {
  const toast = useToast();
  // Quem usa as duas etapas confirma com o código delas; os demais, com a senha ou com um código no e-mail.
  const [byCode, setByCode] = useState(asks.method !== 'password');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`${BASE}/confirm`, byCode ? { code: value } : { password: value });
      onClose(true);
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  const send = async () => {
    try {
      await api.post(`${BASE}/confirm/code`);
      setSent(true);
      toast.success(
        asks.method === 'whatsapp' ? 'Código enviado pelo WhatsApp.' : 'Código enviado por e-mail.',
      );
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const hint =
    asks.method === 'totp'
      ? 'Do aplicativo autenticador.'
      : asks.method === 'whatsapp'
        ? `Enviado pelo WhatsApp${asks.phone ? ` para ${asks.phone}` : ''}.`
        : `Enviado para ${asks.email}.`;
  return (
    <Modal
      open
      onClose={() => onClose(false)}
      dismissible={!busy}
      size="narrow"
      title="Confirme que é você"
      footer={
        <ModalActions
          onCancel={() => onClose(false)}
          cancelDisabled={busy}
          confirmLabel="Confirmar"
          form="ods-confirm"
          loading={busy}
          disabled={!value.trim()}
        />
      }
    >
      <form
        id="ods-confirm"
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <p className="m-0 text-sm text-muted-foreground">
          Esta ação muda algo sensível no ODSign. Vale por alguns minutos.
        </p>
        {byCode ? (
          <Field label="Código" error={error} hint={hint} htmlFor="ods-confirm-code">
            <TextInput
              id="ods-confirm-code"
              autoFocus
              inputMode="numeric"
              autoComplete="one-time-code"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </Field>
        ) : (
          <Field label="Senha do ODSign" error={error} htmlFor="ods-confirm-password">
            <PasswordInput
              id="ods-confirm-password"
              autoFocus
              autoComplete="current-password"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </Field>
        )}
        <div className="flex flex-wrap gap-2">
          {byCode && asks.method !== 'totp' && (
            <Button size="sm" variant="outline" type="button" onClick={() => void send()}>
              {sent ? 'Enviar outro código' : 'Enviar código'}
            </Button>
          )}
          {asks.method === 'password' && (
            <Button
              size="sm"
              variant="ghost"
              type="button"
              onClick={() => {
                setByCode(!byCode);
                setValue('');
                setError(null);
              }}
            >
              {byCode ? 'Usar a senha' : 'Usar um código por e-mail'}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}

export type OdsMethod = 'POST' | 'PUT' | 'DELETE';
const UNCONFIRMED =
  'O ODSign não confirmou este pedido, que pode ter sido atendido. Confira a situação antes de repetir.';

/**
 * Uma ação no ODSign: avisa o andamento, mostra a mensagem de lá, pede "Confirme que é você" quando precisa (e repete o pedido),
 * guarda os erros por campo em `errors` e relê as telas do ODSign, também na falha que não aponta um campo. Devolve o
 * resultado, ou null se não deu certo.
 */
export function useOdsAction() {
  const toast = useToast();
  const client = useQueryClient();
  const confirmIdentity = useContext(ConfirmContext);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const run = useCallback(
    async (
      method: OdsMethod,
      path: string,
      body?: Record<string, unknown> | FormData,
      options: {
        loading?: string;
        success?: string;
        silent?: boolean;
        /** O que o ODSign manda junto da recusa (o relatório do certificado, por exemplo). */
        onRefused?: (flash: Record<string, unknown>) => void;
      } = {},
    ): Promise<OdsResult | null> => {
      const send = async (): Promise<OdsResult> => {
        const url = odsData(path);
        if (body instanceof FormData) return api.upload<OdsResult>(url, body);
        const response = await api.response(method, url, body ?? {});
        return (await response.json()) as OdsResult;
      };
      setPending(true);
      setErrors({});
      const id = options.silent ? undefined : toast.loading(options.loading ?? 'Enviando ao ODSign…');
      try {
        let result: OdsResult;
        try {
          result = await send();
        } catch (e) {
          if (!(e instanceof ApiError) || e.code !== 'ODSIGN_CONFIRM' || !confirmIdentity) throw e;
          if (id !== undefined) toast.dismiss(id);
          if (!(await confirmIdentity(e.details?.confirm as Asks))) return null;
          result = await send();
        }
        if (!options.silent) toast.success(result.message ?? options.success ?? 'Feito.', { id });
        void client.invalidateQueries({ queryKey: ODS_KEY });
        return result;
      } catch (e) {
        if (e instanceof ApiError) {
          setErrors(e.fieldErrors);
          options.onRefused?.((e.details?.flash as Record<string, unknown> | undefined) ?? {});
        }
        // A entrada venceu no meio: a página volta a pedir a conta do ODSign.
        if (e instanceof ApiError && ['ODSIGN_SIGN_IN', 'ODSIGN_OFF'].includes(e.code))
          void client.invalidateQueries({ queryKey: [...ODS_KEY, 'connection'] });
        // Sem confirmação, é nas páginas relidas que a pessoa confere antes de repetir. Na recusa, uma parte pode ter sido
        // feita: um lote com uma conta que fica, uma cobrança que o cartão não aceitou.
        const unconfirmed = unanswered(e);
        if (!(e instanceof ApiError) || !Object.keys(e.fieldErrors).length)
          void client.invalidateQueries({ queryKey: [...ODS_KEY, 'page'] });
        toast.error(unconfirmed ? UNCONFIRMED : errorMessage(e), { id });
        return null;
      } finally {
        setPending(false);
      }
    },
    [toast, client, confirmIdentity],
  );
  const clearError = useCallback((key: string) => setErrors(({ [key]: _gone, ...rest }) => rest), []);
  return { run, pending, errors, setErrors, clearError };
}

/**
 * Abre em outra aba e, com a janela bloqueada pelo navegador, nesta mesma. Com `noopener` no `window.open`, a resposta seria sempre
 * vazia, e os endereços de uso único abririam nas duas.
 */
export function openTab(url: string) {
  const tab = window.open('about:blank', '_blank');
  if (!tab) return window.location.assign(url);
  tab.opener = null;
  tab.location.replace(url);
}

/** Acesso de atendimento: abre o app do ODSign como a pessoa, em outra aba, só para consulta. */
export function useOdsImpersonate() {
  const toast = useToast();
  const confirmIdentity = useContext(ConfirmContext);
  return useCallback(
    async (user: number, reason: string | null) => {
      const ask = () => api.post<{ url: string }>(`${BASE}/impersonate/${user}`, { reason });
      try {
        let result: { url: string };
        try {
          result = await ask();
        } catch (e) {
          if (!(e instanceof ApiError) || e.code !== 'ODSIGN_CONFIRM' || !confirmIdentity) throw e;
          if (!(await confirmIdentity(e.details?.confirm as Asks))) return false;
          result = await ask();
        }
        openTab(result.url);
        return true;
      } catch (e) {
        toast.error(errorMessage(e));
        return false;
      }
    },
    [toast, confirmIdentity],
  );
}

/** A página que cada módulo do ODSign abre aqui: é a área dela que o painel pede. */
const MODULE_PAGE: Record<OdsModule, string> = {
  accounts: odsPath.accounts(),
  users: odsPath.users(),
  billing: odsPath.billing(),
  plans: odsPath.plans(),
  integrations: odsPath.integrations(),
  system: odsPath.settings(),
  team: odsPath.team(),
};

interface OdsContextValue {
  connection: OdsConnection;
  /** Tem o módulo no ODSign e a área dele neste painel: as páginas do módulo abrem. */
  has: (module: OdsModule) => boolean;
  /** Pode mudar algo (quem é do suporte só consulta). */
  canWrite: boolean;
}
const OdsContext = createContext<OdsContextValue | null>(null);

export function OdsProvider({ connection, children }: { connection: OdsConnection; children: ReactNode }) {
  const { canWrite, canOpen } = useSaPerms();
  const value = useMemo<OdsContextValue>(
    () => ({
      connection,
      canWrite,
      has: (module) => connection.modules.includes(module) && canOpen(MODULE_PAGE[module]),
    }),
    [connection, canWrite, canOpen],
  );
  return <OdsContext.Provider value={value}>{children}</OdsContext.Provider>;
}

export function useOds(): OdsContextValue {
  const value = useContext(OdsContext);
  if (!value) throw new Error('useOds fora da área do ODSign');
  return value;
}

/** Senha, celular e duas etapas de quem usa o console são da conta da pessoa, no app do ODSign. */
export const odsProfile = (connection: Pick<OdsConnection, 'url'>) =>
  `${connection.url}/configuracoes/perfil`;

/** Entrar com a conta do ODSign, uma vez por pessoa do painel: daí em diante, tudo vai em nome dela. */
export function OdsSignIn({ message, url }: { message?: string | null; url: string }) {
  const setConnection = useSetOdsConnection();
  const toast = useToast();
  const [email, setEmail] = useState('');
  const [asks, setAsks] = useState<{
    password: boolean;
    two_factor: string | null;
    phone: string | null;
  } | null>(null);
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needsCode = !!asks && (!!asks.two_factor || !asks.password);
  const call = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const submit = () =>
    call(async () => {
      if (!asks) {
        setAsks(await api.post(`${BASE}/sign-in/asks`, { email }));
        return;
      }
      const view = await api.post<OdsConnection>(`${BASE}/sign-in`, {
        email,
        password: password || null,
        code: code || null,
      });
      setConnection(view);
      toast.success('Conta do ODSign ligada a este painel.');
    });
  return (
    <form
      data-fields="stacked"
      className="flex max-w-md flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {message && <Banner tone="info">{message}</Banner>}
      <Field label="E-mail no ODSign" htmlFor="ods-email" error={asks ? null : error}>
        <TextInput
          id="ods-email"
          type="email"
          autoComplete="username"
          required
          value={email}
          readOnly={!!asks}
          onChange={(event) => setEmail(event.target.value)}
        />
      </Field>
      {asks?.password && (
        <Field label="Senha do ODSign" htmlFor="ods-password" error={error}>
          <PasswordInput
            id="ods-password"
            autoFocus
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Field>
      )}
      {needsCode && (
        <Field
          label="Código"
          htmlFor="ods-code"
          error={asks?.password ? null : error}
          hint={asks?.two_factor === 'totp' ? 'Do aplicativo autenticador.' : undefined}
        >
          <TextInput
            id="ods-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </Field>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>
          {asks ? 'Entrar' : 'Continuar'}
        </Button>
        {needsCode && asks?.two_factor !== 'totp' && (
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              void call(async () => {
                await api.post(`${BASE}/sign-in/code`, { email });
                toast.success('Código enviado.');
              })
            }
          >
            Enviar código
          </Button>
        )}
        {asks && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setAsks(null);
              setPassword('');
              setCode('');
              setError(null);
            }}
          >
            Trocar o e-mail
          </Button>
        )}
      </div>
      <p className="m-0 text-xs text-muted-foreground">
        A senha e a verificação em duas etapas são da{' '}
        <a href={odsProfile({ url })} target="_blank" rel="noopener noreferrer">
          sua conta no ODSign
        </a>
        .
      </p>
    </form>
  );
}

/** Chave gerada no ODSign: liga o painel a ele. */
export function OdsKeyForm({ onDone }: { onDone?: () => void }) {
  const setConnection = useSetOdsConnection();
  const toast = useToast();
  const [keyId, setKeyId] = useState('');
  const [secret, setSecret] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErrors({});
    try {
      setConnection(await api.put<OdsConnection>(`${BASE}/key`, { keyId, secret }));
      toast.success('ODSign ligado a este painel.');
      onDone?.();
    } catch (e) {
      if (e instanceof ApiError) setErrors(e.fieldErrors);
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      data-fields="stacked"
      className="flex max-w-md flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Field label="Código" htmlFor="ods-key-id" error={errors.keyId}>
        <TextInput
          id="ods-key-id"
          autoComplete="off"
          value={keyId}
          onChange={(e) => setKeyId(e.target.value)}
        />
      </Field>
      <Field label="Segredo" htmlFor="ods-key-secret" error={errors.secret}>
        <PasswordInput
          id="ods-key-secret"
          autoComplete="off"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
        />
      </Field>
      <div>
        <Button type="submit" loading={busy} disabled={!keyId || !secret}>
          Ligar o ODSign
        </Button>
      </div>
    </form>
  );
}
