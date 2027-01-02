import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useToast } from '@orvya/ui';
import { GoogleLogo, googleErrorMessage } from '@/components/GoogleSignIn';
import { MicrosoftLogo, microsoftErrorMessage } from '@/components/MicrosoftSignIn';
import { api, errorMessage } from '@/lib/api';
import { useMe, useRefreshMe, type Me } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { usePageRestored } from '@/lib/usePageRestored';
import { AccessRow } from './AccessRow';
import { PasswordConfirmModal, passwordError } from './PasswordConfirmModal';

const PROVIDERS = {
  google: {
    name: 'Google',
    logo: <GoogleLogo />,
    setting: 'googleLoginEnabled',
    errorParam: 'erroGoogle',
    errorMessage: googleErrorMessage,
    opening: 'Abrindo o Google para concluir a conexão…',
    confirm: 'Continuar no Google',
  },
  microsoft: {
    name: 'Microsoft',
    logo: <MicrosoftLogo />,
    setting: 'microsoftLoginEnabled',
    errorParam: 'erroMicrosoft',
    errorMessage: microsoftErrorMessage,
    opening: 'Abrindo a Microsoft para concluir a conexão…',
    confirm: 'Continuar na Microsoft',
  },
} as const;
type Provider = keyof typeof PROVIDERS;

/** Por onde entra a conta sem senha própria: "o Google e a Microsoft". */
export const signInProviders = (user: Me['user']) =>
  new Intl.ListFormat('pt-BR').format(
    [user.google && 'o Google', user.microsoft && 'a Microsoft', user.apple && 'a Apple'].filter(
      (name): name is string => !!name,
    ),
  );

/** A conta do provedor usada para entrar: a conectada, se dá para conectar e o modal de conectar/desconectar. */
function useProviderLink(provider: Provider) {
  const { name, setting, errorParam, errorMessage: linkError } = PROVIDERS[provider];
  const me = useMe();
  const toast = useToast();
  const refresh = useRefreshMe();
  const [params, setParams] = useSearchParams();
  const [modal, setModal] = useState<'link' | 'unlink' | null>(null);
  const pub = useQuery({
    queryKey: ['public', 'settings'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<Partial<Record<typeof setting, boolean>>>('/public/settings', undefined, { signal }),
    retry: false,
  });
  const linked = me.user[provider];

  // Desfecho da conexão feita no provedor (retorno por redirecionamento): aviso único e limpeza da URL.
  useEffect(() => {
    const connected = params.get(provider) === 'conectada';
    const error = params.get(errorParam);
    if (!connected && !error) return;
    if (connected)
      toast.success(`Conta ${name} conectada. As outras sessões foram encerradas.`, {
        id: `${provider}-link-result`,
      });
    else if (error) toast.error(linkError(error), { id: `${provider}-link-result` });
    setParams(
      (p) => {
        p.delete(provider);
        p.delete(errorParam);
        return p;
      },
      { replace: true },
    );
  }, [params, setParams, toast, provider, name, errorParam, linkError]);

  return {
    linked,
    available: !!linked || !!pub.data?.[setting],
    open: setModal,
    dialog: modal && (
      <LinkModal
        provider={provider}
        mode={modal}
        onClose={() => setModal(null)}
        onUnlinked={() => void refresh()}
      />
    ),
  };
}

/** Meu perfil › Identificação › Contato e acesso: a conta Google ou Microsoft como mais uma linha. */
export function ProviderLinkRow({ provider }: { provider: Provider }) {
  const { name, logo } = PROVIDERS[provider];
  const { linked, available, open, dialog } = useProviderLink(provider);
  if (!available) return null;
  return (
    <>
      <AccessRow
        logo={logo}
        label={`Conta ${name}`}
        value={
          linked ? (
            (linked.email ?? 'Conectada')
          ) : (
            <span className="text-muted-foreground">Não conectada</span>
          )
        }
        hint={
          linked
            ? linked.linkedAt
              ? `Conectada em ${dateTime(linked.linkedAt)}`
              : undefined
            : 'Entre no Orvya com um clique.'
        }
        action={
          <Button
            variant="outline"
            size="sm"
            aria-label={`${linked ? 'Desconectar' : 'Conectar'} conta ${name}`}
            onClick={() => open(linked ? 'unlink' : 'link')}
          >
            {linked ? 'Desconectar' : 'Conectar'}
          </Button>
        }
      />
      {dialog}
    </>
  );
}

function LinkModal({
  provider,
  mode,
  onClose,
  onUnlinked,
}: {
  provider: Provider;
  mode: 'link' | 'unlink';
  onClose: () => void;
  onUnlinked: () => void;
}) {
  const { name, opening, confirm } = PROVIDERS[provider];
  const toast = useToast();
  const [fieldError, setFieldError] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (password: string) =>
      mode === 'link'
        ? api.post<{ url: string }>(`/auth/${provider}/link`, { password })
        : api.del(`/auth/${provider}/link`, { password }).then(() => null),
    onMutate: () =>
      toast.loading(mode === 'link' ? 'Confirmando senha…' : `Desconectando conta ${name}…`),
    onSuccess: (r, _v, id) => {
      if (r && 'url' in r) {
        // A conexão só termina no provedor: o desfecho é avisado no retorno.
        toast.info(opening, { id });
        window.location.assign(r.url);
      } else {
        toast.success(`Conta ${name} desconectada.`, { id });
        onUnlinked();
        onClose();
      }
    },
    onError: (e, _v, id) => {
      const fe = passwordError(e);
      if (fe) setFieldError(fe);
      toast.error(fe ?? errorMessage(e), { id });
    },
  });
  // Desistiu na tela do provedor e voltou: o botão responde de novo.
  usePageRestored(() => m.reset());
  return (
    <PasswordConfirmModal
      id={`${provider}-pw`}
      title={`${mode === 'link' ? 'Conectar' : 'Desconectar'} conta ${name}`}
      text={
        mode === 'link'
          ? `Confirme sua senha e escolha a conta ${name}. As outras sessões serão encerradas.`
          : `Confirme sua senha. Depois, não será mais possível entrar com a conta ${name}.`
      }
      confirmLabel={mode === 'link' ? confirm : 'Desconectar'}
      loading={m.isPending || (m.isSuccess && mode === 'link')}
      danger={mode === 'unlink'}
      error={fieldError}
      setError={setFieldError}
      onSubmit={(password) => m.mutate(password)}
      onClose={onClose}
    />
  );
}
