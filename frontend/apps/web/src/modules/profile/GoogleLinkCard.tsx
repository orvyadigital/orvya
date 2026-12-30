import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useToast } from '@orvya/ui';
import { GoogleLogo, googleErrorMessage } from '@/components/GoogleSignIn';
import { api, errorMessage } from '@/lib/api';
import { useMe, useRefreshMe } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { AccessRow } from './AccessRow';
import { PasswordConfirmModal, passwordError } from './PasswordConfirmModal';

/** Conta Google usada no "Entrar com Google": a conta conectada, se dá para conectar e o modal de conectar/desconectar. */
function useGoogleLink() {
  const me = useMe();
  const toast = useToast();
  const refresh = useRefreshMe();
  const [params, setParams] = useSearchParams();
  const [modal, setModal] = useState<'link' | 'unlink' | null>(null);
  const pub = useQuery({
    queryKey: ['public', 'settings'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<{ googleLoginEnabled?: boolean }>('/public/settings', undefined, { signal }),
    retry: false,
  });
  const linked = me.user.google;

  // Desfecho da conexão feita no Google (retorno por redirecionamento): aviso único e limpeza da URL.
  useEffect(() => {
    const connected = params.get('google') === 'conectada';
    const error = params.get('erroGoogle');
    if (!connected && !error) return;
    if (connected)
      toast.success('Conta Google conectada. As outras sessões foram encerradas.', {
        id: 'google-link-result',
      });
    else if (error) toast.error(googleErrorMessage(error), { id: 'google-link-result' });
    setParams(
      (p) => {
        p.delete('google');
        p.delete('erroGoogle');
        return p;
      },
      { replace: true },
    );
  }, [params, setParams, toast]);

  return {
    linked,
    available: !!linked || !!pub.data?.googleLoginEnabled,
    open: setModal,
    dialog: modal && (
      <LinkModal mode={modal} onClose={() => setModal(null)} onUnlinked={() => void refresh()} />
    ),
  };
}

/** Meu perfil › Identificação › Contato e acesso: a conta Google como mais uma linha (22/12/2026; antes, em Segurança). */
export function GoogleLinkRow() {
  const { linked, available, open, dialog } = useGoogleLink();
  if (!available) return null;
  return (
    <>
      <AccessRow
        logo={<GoogleLogo />}
        label="Conta Google"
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
            aria-label={linked ? 'Desconectar conta Google' : 'Conectar conta Google'}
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
  mode,
  onClose,
  onUnlinked,
}: {
  mode: 'link' | 'unlink';
  onClose: () => void;
  onUnlinked: () => void;
}) {
  const toast = useToast();
  const [fieldError, setFieldError] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: (password: string) =>
      mode === 'link'
        ? api.post<{ url: string }>('/auth/google/link', { password })
        : api.del('/auth/google/link', { password }).then(() => null),
    onMutate: () => toast.loading(mode === 'link' ? 'Confirmando senha…' : 'Desconectando conta Google…'),
    onSuccess: (r, _v, id) => {
      if (r && 'url' in r) {
        // A conexão só termina no Google: o desfecho é avisado no retorno.
        toast.info('Abrindo o Google para concluir a conexão…', { id });
        window.location.assign(r.url);
      } else {
        toast.success('Conta Google desconectada.', { id });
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
  return (
    <PasswordConfirmModal
      id="g-pw"
      title={mode === 'link' ? 'Conectar conta Google' : 'Desconectar conta Google'}
      text={
        mode === 'link'
          ? 'Confirme sua senha e escolha a conta Google. As outras sessões serão encerradas.'
          : 'Confirme sua senha. Depois, o login será só por e-mail e senha.'
      }
      confirmLabel={mode === 'link' ? 'Continuar no Google' : 'Desconectar'}
      loading={m.isPending || (m.isSuccess && mode === 'link')}
      danger={mode === 'unlink'}
      error={fieldError}
      setError={setFieldError}
      onSubmit={(password) => m.mutate(password)}
      onClose={onClose}
    />
  );
}
