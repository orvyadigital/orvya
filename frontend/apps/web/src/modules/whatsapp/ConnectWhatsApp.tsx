import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Banner, Button, FormStack, Icon, Modal, ModalActions } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { api, ApiError, errorMessage } from '@/lib/api';
import { keys, type Connection, type ConnectionMode, type ConnectionsOverview } from './api';
import { loadSdk, openSignup } from './embeddedSignup';

/** Vale para as duas formas de conexão. */
const COST =
  'A Meta cobra do escritório os modelos e as respostas acima do limite grátis do mês, enviados pelo Orvya.';

/**
 * Glifo oficial do WhatsApp (centro de marca da Meta), sem mudança na cor nem no desenho. Na coexistência leva o "+" ao
 * lado (28/12/2026, pedido do dono).
 */
export function WhatsAppLogo({ mode, className }: { mode: ConnectionMode; className?: string }) {
  return (
    <span className={cn('flex shrink-0 items-start gap-0.5', className)}>
      <img src="/brand/integrations/whatsapp.svg" alt="" className="size-9" />
      {mode === 'COEXISTENCE' && (
        <Icon name="plus" className="-mt-0.5 size-4! text-success" data-coexistence="" aria-hidden />
      )}
    </span>
  );
}

/** As duas formas de conectar um número: onde a equipe atende, para quem serve e o que muda. */
const KINDS: { mode: ConnectionMode; title: string; where: string; description: string; facts: string[] }[] =
  [
    {
      mode: 'CLOUD',
      title: 'WhatsApp Business API',
      where: 'Só no Orvya',
      description: 'Para um número novo ou que não está em um aplicativo.',
      facts: [
        'Várias pessoas atendem pelo Orvya',
        'O número não pode estar em uso em um aplicativo do WhatsApp',
        'As conversas começam da data da conexão',
      ],
    },
    {
      mode: 'COEXISTENCE',
      title: 'WhatsApp Business APP Coexistência',
      where: 'Celular + Orvya',
      description: 'Para o número que já está no WhatsApp Business do celular.',
      facts: [
        'O aplicativo do celular continua funcionando',
        'Traz os contatos e até 6 meses de conversas',
        'O que sai pelo celular não é cobrado pela Meta',
      ],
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
  heading?: 'h2' | 'h3' | 'h4';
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
        <>
          <ul className="m-0 grid list-none gap-4 p-0 md:grid-cols-2">
            {KINDS.map((kind) => (
              <li
                key={kind.mode}
                className="flex flex-col rounded-lg border border-border bg-card p-5 text-left"
              >
                <div className="flex items-center justify-between gap-3">
                  <WhatsAppLogo mode={kind.mode} />
                  <Badge tone="neutral">{kind.where}</Badge>
                </div>
                <Heading className="m-0 mt-4 text-base font-semibold text-foreground">{kind.title}</Heading>
                <p className="m-0 mt-1 text-sm text-muted-foreground">{kind.description}</p>
                <ul className="m-0 mt-4 flex list-none flex-col gap-2 border-t border-border p-0 pt-4 text-sm">
                  {kind.facts.map((fact) => (
                    <li key={fact} className="flex items-start gap-2">
                      <Icon name="check" className="mt-0.5 size-4! shrink-0 text-success" aria-hidden />
                      <span className="min-w-0">{fact}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-auto pt-5">
                  <Button
                    className="w-full"
                    aria-label={`Conectar ${kind.title}`}
                    disabled={!signup || full}
                    onClick={() => setMode(kind.mode)}
                  >
                    Conectar
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <p className="m-0 text-xs text-muted-foreground">{COST}</p>
        </>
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

/** Os passos da janela da Meta e o botão que a abre, já na forma escolhida no cartão. */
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
  const steps = [
    'Entre com o Facebook de quem administra a empresa.',
    'Confirme o acesso do ODSign, o nome do nosso aplicativo na Meta.',
    ...(phone
      ? [
          'No celular, abra o WhatsApp Business atualizado e leia o código.',
          'Aceite compartilhar o histórico para trazer até 6 meses de conversas.',
        ]
      : ['Informe o número. Ele não pode estar em uso em um aplicativo do WhatsApp.']),
  ];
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
      description="A conexão é feita em uma janela da Meta. Siga estes passos:"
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
        <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label="Passos na janela da Meta">
          {steps.map((step, n) => (
            <li key={step} className="flex items-start gap-3 text-sm">
              <span
                aria-hidden
                className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-medium tabular-nums"
              >
                {n + 1}
              </span>
              <span className="min-w-0 pt-0.5">{step}</span>
            </li>
          ))}
        </ol>
        <p className="m-0 text-xs text-muted-foreground">{COST}</p>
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
