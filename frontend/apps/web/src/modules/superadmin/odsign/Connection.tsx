import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import {
  Badge,
  Banner,
  Button,
  Card,
  DescriptionList,
  Modal,
  useConfirm,
  useToast,
  type BadgeTone,
  type ConfirmOptions,
} from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { useSaPerms } from '../ui';
import {
  OdsKeyForm,
  odsProfile,
  OdsSignIn,
  useOdsConnection,
  useSetOdsConnection,
  type OdsConnection,
} from './client';

/** Desfaz um lado da ligação com o ODSign, com a confirmação. */
function useDisconnect(path: string, confirmation: ConfirmOptions, done: string) {
  const setConnection = useSetOdsConnection();
  const toast = useToast();
  const confirm = useConfirm();
  const m = useMutation({
    mutationFn: () => api.del<OdsConnection>(`/superadmin/odsign/${path}`),
    onSuccess: (view) => {
      setConnection(view);
      toast.success(done);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return { pending: m.isPending, run: async () => (await confirm(confirmation)) && m.mutate() };
}

/** No perfil: a conta do ODSign com que a pessoa age por lá. Senha, celular e duas etapas mudam no app do ODSign. */
export function OdsAccountCard() {
  const c = useOdsConnection().data;
  const { pending, run } = useDisconnect(
    'sign-in',
    {
      title: 'Desligar a sua conta do ODSign?',
      message: 'As páginas do ODSign param de abrir para você neste painel até entrar de novo.',
      confirmLabel: 'Desligar a conta',
      danger: true,
    },
    'Conta do ODSign desligada deste painel.',
  );
  if (!c || c.state === 'off') return null;
  return (
    <Card
      title="Conta do ODSign"
      action={
        c.state !== 'sign-in' && (
          <Button size="sm" variant="ghost" loading={pending} onClick={() => void run()}>
            Desligar
          </Button>
        )
      }
    >
      {c.state === 'sign-in' ? (
        <OdsSignIn url={c.url} message={c.message} />
      ) : (
        <>
          {c.person ? (
            <DescriptionList
              items={[
                ['Nome', c.person.name],
                ['E-mail', c.person.email],
              ]}
            />
          ) : (
            <Banner tone="warning">{c.message}</Banner>
          )}
          <p className="mt-4 mb-0 text-sm">
            <a href={odsProfile(c)} target="_blank" rel="noopener noreferrer">
              Mudar senha, celular ou verificação em duas etapas no ODSign
            </a>
          </p>
        </>
      )}
    </Card>
  );
}

const SITUATION: Record<OdsConnection['state'], { label: string; tone: BadgeTone }> = {
  on: { label: 'Ligado', tone: 'success' },
  'sign-in': { label: 'Ligado', tone: 'success' },
  error: { label: 'Com erro', tone: 'danger' },
  off: { label: 'Desligado', tone: 'neutral' },
};

/** Em Integrações: a chave que liga o painel ao ODSign, com a troca dela. */
export function OdsKeyCard() {
  const c = useOdsConnection().data;
  const { canPlatform, canWrite } = useSaPerms();
  const [changing, setChanging] = useState(false);
  const { pending, run } = useDisconnect(
    'key',
    {
      title: 'Desligar o ODSign deste painel?',
      message:
        'As páginas do ODSign param de abrir aqui para toda a equipe, e cada pessoa entra de novo quando ele for religado. O app do ODSign continua funcionando.',
      confirmLabel: 'Desligar o ODSign',
      danger: true,
    },
    'ODSign desligado deste painel.',
  );
  if (!c || c.state === 'off' || !canPlatform) return null;
  const { label, tone } = SITUATION[c.state];
  return (
    <Card
      className="mt-5"
      title="Ligação com o ODSign"
      meta={
        <Badge status tone={tone}>
          {label}
        </Badge>
      }
      action={
        canWrite && (
          <>
            <Button size="sm" variant="outline" onClick={() => setChanging(true)}>
              Trocar a chave
            </Button>
            <Button size="sm" variant="ghost" loading={pending} onClick={() => void run()}>
              Desligar
            </Button>
          </>
        )
      }
      rows={[
        ['Endereço', c.url],
        ['Código da chave', c.keyId],
      ]}
    >
      {c.state === 'error' && c.message}
      {changing && (
        <Modal open size="narrow" onClose={() => setChanging(false)} title="Trocar a chave do ODSign">
          <p className="mt-0 text-sm text-muted-foreground">
            Gere a chave nova no servidor do ODSign e cole aqui. A anterior deixa de valer.
          </p>
          <OdsKeyForm onDone={() => setChanging(false)} />
        </Modal>
      )}
    </Card>
  );
}
