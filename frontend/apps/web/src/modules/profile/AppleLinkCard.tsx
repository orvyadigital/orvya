import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, useToast } from '@orvya/ui';
import { AppleLogo, useAppleWebStart } from '@/components/AppleSignInButton';
import { api, errorMessage } from '@/lib/api';
import { appleSignIn } from '@/lib/appleId';
import { useMe, useRefreshMe } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { AccessRow } from './AccessRow';
import { PasswordConfirmModal, passwordError } from './PasswordConfirmModal';

/**
 * Meu perfil › Identificação › Contato e acesso: conectar/desconectar o ID Apple usado no "Continuar com a Apple" (web e
 * iPhone), numa linha abaixo da Conta Google (22/12/2026; antes, na aba Segurança). Como no Google, exige a senha atual e
 * encerra as outras sessões. Aparece quando o login da Apple no web está ligado ou quando a conta já tem um ID Apple
 * (ligado pelo iPhone), para poder desconectar.
 */
export function AppleLinkRow() {
  const me = useMe();
  const refresh = useRefreshMe();
  const [modal, setModal] = useState<'link' | 'unlink' | null>(null);
  const pub = useQuery({
    queryKey: ['public', 'settings'],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<{ appleLoginEnabled?: boolean }>('/public/settings', undefined, { signal }),
    retry: false,
  });
  const linked = me.user.apple;
  if (!linked && !pub.data?.appleLoginEnabled) return null;
  return (
    <>
      <AccessRow
        logo={<AppleLogo className="text-foreground" />}
        label="ID Apple"
        value={
          linked ? (
            (linked.email ?? 'Conectado')
          ) : (
            <span className="text-muted-foreground">Não conectado</span>
          )
        }
        hint={
          linked
            ? linked.linkedAt
              ? `Conectado em ${dateTime(linked.linkedAt)}`
              : undefined
            : 'Entre no Orvya com a Apple, no navegador e no iPhone.'
        }
        action={
          <Button
            variant="outline"
            size="sm"
            aria-label={linked ? 'Desconectar ID Apple' : 'Conectar ID Apple'}
            onClick={() => setModal(linked ? 'unlink' : 'link')}
          >
            {linked ? 'Desconectar' : 'Conectar'}
          </Button>
        }
      />
      {modal === 'link' && <LinkModal onClose={() => setModal(null)} onDone={() => void refresh()} />}
      {modal === 'unlink' && <UnlinkModal onClose={() => setModal(null)} onDone={() => void refresh()} />}
    </>
  );
}

/** Senha atual e, no mesmo clique, o popup da Apple (o Safari só abre a janela dentro do clique). */
function LinkModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { sdk, start, ready, error: loadError } = useAppleWebStart();
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (password: string) => {
    if (busy || !sdk.data || !start.data) return;
    setBusy(true);
    let consumed = false;
    try {
      const response = await appleSignIn(sdk.data, start.data);
      if (!response) return;
      consumed = true;
      const id = toast.loading('Conectando ID Apple…');
      try {
        await api.post('/auth/apple/link', {
          identityToken: response.authorization.id_token,
          authorizationCode: response.authorization.code,
          password,
        });
        toast.success('ID Apple conectado. As outras sessões foram encerradas.', { id });
        onDone();
        onClose();
      } catch (e) {
        const fe = passwordError(e);
        if (fe) setFieldError(fe);
        toast.error(fe ?? errorMessage(e), { id });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : errorMessage(e));
    } finally {
      setBusy(false);
      if (consumed) void start.refetch();
    }
  };

  return (
    <PasswordConfirmModal
      id="apple-pw"
      title="Conectar ID Apple"
      text="Confirme sua senha e entre com seu ID Apple. As outras sessões serão encerradas."
      loadError={loadError ? 'Não foi possível carregar a Apple. Feche e tente de novo.' : undefined}
      confirmLabel="Continuar com a Apple"
      loading={busy || (!ready && !loadError)}
      error={fieldError}
      setError={setFieldError}
      onSubmit={(password) => void submit(password)}
      onClose={onClose}
    />
  );
}

function UnlinkModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (password: string) => {
    setBusy(true);
    const id = toast.loading('Desconectando ID Apple…');
    try {
      await api.del('/auth/apple/link', { password });
      toast.success('ID Apple desconectado.', { id });
      onDone();
      onClose();
    } catch (e) {
      const fe = passwordError(e);
      if (fe) setFieldError(fe);
      toast.error(fe ?? errorMessage(e), { id });
    } finally {
      setBusy(false);
    }
  };

  return (
    <PasswordConfirmModal
      id="apple-pw-off"
      title="Desconectar ID Apple"
      text="Confirme sua senha. Depois, não será mais possível entrar com a Apple, nem no iPhone."
      confirmLabel="Desconectar"
      loading={busy}
      danger
      error={fieldError}
      setError={setFieldError}
      onSubmit={(password) => void submit(password)}
      onClose={onClose}
    />
  );
}
