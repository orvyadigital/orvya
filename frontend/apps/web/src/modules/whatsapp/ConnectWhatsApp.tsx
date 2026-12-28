import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banner, Button, FormStack, Icon, Modal, ModalActions, type IconName } from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { keys, type Connection, type ConnectionMode, type ConnectionsOverview } from './api';
import { loadSdk, openSignup } from './embeddedSignup';

/** As duas formas de conectar um número, com o nome que a Meta dá a cada uma. */
const KINDS: { mode: ConnectionMode; icon: IconName; title: string; description: string }[] = [
  {
    mode: 'CLOUD',
    icon: 'whatsapp-line',
    title: 'WhatsApp Business API',
    description: 'Para um número novo ou fora do aplicativo. A equipe atende só pelo Orvya.',
  },
  {
    mode: 'COEXISTENCE',
    icon: 'whatsapp-plus',
    title: 'WhatsApp Business APP Coexistência',
    description:
      'Para o número que já está no aplicativo. Atenda pelo celular e pelo Orvya, com os contatos e as conversas.',
  },
];

/**
 * Cartões para conectar um número, em Integrações › WhatsApp e no CRM sem nenhum número. Com o limite do plano cheio, os
 * cartões dão lugar ao aviso; sem nenhum número conectado, ficam à vista, com o botão desligado.
 */
export function ConnectOptions({
  overview: { limit, used, signup },
  heading: Heading = 'h3',
  onConnected,
}: {
  overview: ConnectionsOverview;
  /** Nível do nome do cartão, conforme o título que vem antes dele na tela. */
  heading?: 'h2' | 'h3';
  onConnected: (connection: Connection) => void;
}) {
  const [mode, setMode] = useState<ConnectionMode | null>(null);
  const full = used >= limit;
  return (
    <div className="flex flex-col gap-4">
      {!signup && (
        <Banner tone="info">A conexão com a Meta ainda não está disponível. Tente mais tarde.</Banner>
      )}
      {full && (
        <p className="m-0 text-sm text-muted-foreground">
          {limit === 0 ? 'O plano atual não inclui números de WhatsApp.' : 'O limite do plano foi atingido.'}{' '}
          <Link to="/app/plan">Ver planos</Link>
        </p>
      )}
      {(!full || !used) && (
        <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2">
          {KINDS.map((kind) => (
            <li
              key={kind.mode}
              className="flex flex-col items-start rounded-lg border border-border bg-card p-5 text-left"
            >
              <span className="flex size-12 items-center justify-center rounded-lg bg-success-soft text-success">
                <Icon name={kind.icon} className="size-6" />
              </span>
              <Heading className="m-0 mt-4 text-base font-semibold text-foreground">{kind.title}</Heading>
              <p className="m-0 mt-1 text-sm text-muted-foreground">{kind.description}</p>
              <div className="mt-auto pt-6">
                <Button
                  aria-label={`Conectar ${kind.title}`}
                  disabled={!signup || full}
                  onClick={() => setMode(kind.mode)}
                >
                  Conectar
                  <Icon name="arrow-right" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {mode && signup && (
        <ConnectModal
          mode={mode}
          signup={signup}
          onClose={() => setMode(null)}
          onConnected={(connection) => {
            setMode(null);
            onConnected(connection);
          }}
        />
      )}
    </div>
  );
}

/** O que esperar da janela da Meta e o botão que a abre, já na forma escolhida no cartão. */
export function ConnectModal({
  mode,
  signup,
  onClose,
  onConnected,
}: {
  mode: ConnectionMode;
  signup: NonNullable<ConnectionsOverview['signup']>;
  onClose: () => void;
  onConnected: (connection: Connection) => void;
}) {
  const qc = useQueryClient();
  const phone = mode === 'COEXISTENCE';
  // Carrega antes do clique: a janela da Meta tem de abrir na hora, ou o navegador a bloqueia.
  const sdk = useQuery({
    queryKey: ['whatsapp', 'sdk', signup.appId],
    queryFn: () => loadSdk(signup),
    staleTime: Infinity,
    retry: false,
  });
  // Enquanto a janela da Meta está aberta, dá para desistir; depois dela, o Orvya está gravando o número.
  const [waiting, setWaiting] = useState<AbortController | null>(null);
  const connect = useMutation({
    mutationFn: async () => {
      const abort = new AbortController();
      setWaiting(abort);
      const result = await openSignup(sdk.data!, signup, phone, abort.signal).finally(() => setWaiting(null));
      return result && !abort.signal.aborted ? api.post<Connection>('/whatsapp/connections', result) : null;
    },
    onSuccess: (connection) => {
      if (!connection) return;
      void qc.invalidateQueries({ queryKey: keys.connections });
      void qc.invalidateQueries({ queryKey: keys.summary });
      onConnected(connection);
    },
  });
  const saving = connect.isPending && !waiting;
  const close = () => {
    waiting?.abort();
    onClose();
  };
  return (
    <Modal
      open
      size="medium"
      onClose={close}
      dismissible={!saving}
      title={KINDS.find((kind) => kind.mode === mode)!.title}
      footer={
        <ModalActions
          onCancel={close}
          cancelDisabled={saving}
          confirmLabel="Continuar na Meta"
          loading={connect.isPending}
          disabled={!sdk.data}
          onConfirm={() => connect.mutate()}
        />
      }
    >
      <FormStack>
        <Banner tone="info" title="O que esperar da janela da Meta">
          <ul className="m-0 pl-4">
            <li>Entre com o Facebook de quem administra a empresa.</li>
            <li>A Meta mostra o nome ODSign, nosso aplicativo.</li>
            <li>
              {phone
                ? 'No celular, abra o WhatsApp Business atualizado e leia o código. Aceite compartilhar o histórico para trazer até 6 meses de conversas.'
                : 'O número não pode estar em uso em um aplicativo do WhatsApp.'}
            </li>
            <li>
              A Meta cobra do escritório os modelos e as respostas acima do limite grátis do mês.
              {phone && ' O que sai pelo celular não é cobrado.'}
            </li>
          </ul>
        </Banner>
        {sdk.isError && (
          <Banner
            tone="warning"
            title="A janela da Meta não carregou."
            action={
              <Button size="sm" variant="outline" onClick={() => void sdk.refetch()}>
                Tentar de novo
              </Button>
            }
          >
            Um bloqueador de anúncios pode estar impedindo. Libere o Orvya e tente de novo.
          </Banner>
        )}
        {waiting && (
          <Banner tone="gray" title="Continue na janela da Meta.">
            Se ela não abriu, libere as janelas pop-up do Orvya no navegador, cancele e tente de novo.
          </Banner>
        )}
        {connect.isError && (
          <Banner tone="danger" title="Não foi possível conectar.">
            {connect.error instanceof ApiError
              ? errorMessage(connect.error)
              : 'A Meta não concluiu a conexão. Tente de novo.'}
          </Banner>
        )}
        {connect.isSuccess && !connect.data && (
          <Banner tone="gray">A janela foi fechada antes do fim. Nada foi conectado.</Banner>
        )}
      </FormStack>
    </Modal>
  );
}
