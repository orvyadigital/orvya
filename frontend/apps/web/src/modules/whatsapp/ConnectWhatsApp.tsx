import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banner, Button, FormStack, Icon, Modal, ModalActions } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { api, ApiError, errorMessage } from '@/lib/api';
import { keys, type Connection, type ConnectionMode, type ConnectionsOverview } from './api';
import { ConnectQrModal } from './ConnectQrModal';
import { loadSdk, openSignup } from './embeddedSignup';

/** Vale para as duas formas oficiais de conexão. */
const COST =
  'A Meta cobra do escritório os modelos e as respostas acima do limite grátis do mês, enviados pelo Orvya.';
/** Embaixo dos cartões, quando o QR Code também aparece. */
const COST_WITH_QR =
  'A conexão por QR Code é gratuita e não gera cobrança por mensagem. Nas conexões oficiais, a Meta cobra do escritório os modelos e as respostas acima do limite grátis do mês, enviados pelo Orvya.';

/**
 * Ícones das conexões, todos em verde e sem fundo: o glifo oficial do WhatsApp (centro de marca da Meta) na API e o
 * balão aberto para o "+" na coexistência e para o código no QR Code (desenhos pedidos pelo dono).
 */
export function WhatsAppLogo({ mode, className }: { mode: ConnectionMode; className?: string }) {
  return (
    <img src={`/brand/integrations/${LOGO[mode]}.svg`} alt="" className={cn('size-7 shrink-0', className)} />
  );
}

const LOGO: Record<ConnectionMode, string> = {
  CLOUD: 'whatsapp',
  COEXISTENCE: 'whatsapp-coexistence',
  QR: 'whatsapp-qr',
};

/** As formas de conectar um número: para quem serve e o que muda. */
const KINDS: {
  mode: ConnectionMode;
  title: string;
  description: string;
  facts: string[];
  risk?: string;
}[] = [
  {
    mode: 'CLOUD',
    title: 'WhatsApp Business API',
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
    description: 'Para o número que já está no WhatsApp Business do celular.',
    facts: [
      'O aplicativo do celular continua funcionando',
      'Traz os contatos e até 6 meses de conversas',
      'O que sai pelo celular não é cobrado pela Meta',
    ],
  },
  {
    mode: 'QR',
    title: 'WhatsApp por QR Code',
    description: 'Para quem não pode usar as conexões oficiais. Serve o WhatsApp comum ou o Business.',
    facts: [
      'O aplicativo do celular continua funcionando',
      'Traz contatos, fotos de perfil e até 6 meses de conversas',
    ],
    risk: 'Método não oficial de conexão, pode acarretar restrições em caso de uso indevido',
  },
];

/**
 * Cartões para conectar um número, em Integrações › WhatsApp e no CRM sem nenhum número. Com o limite do plano cheio, os
 * cartões dão lugar ao aviso; sem nenhum número conectado, ficam à vista, com o botão desligado.
 */
export function ConnectOptions({
  overview: { limit, used, signup, qr },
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
  const kinds = KINDS.filter((kind) => kind.mode !== 'QR' || qr);
  return (
    <div className="flex flex-col gap-4">
      {!signup && (
        <Banner tone="info">A conexão oficial da Meta ainda não está disponível. Tente mais tarde.</Banner>
      )}
      {full && (
        <p className="m-0 text-sm text-muted-foreground">
          {limit === 0 ? 'O plano atual não inclui números de WhatsApp.' : 'O limite do plano foi atingido.'}{' '}
          <Link to="/app/plan">Ver planos</Link>
        </p>
      )}
      {(!full || !used) && (
        <>
          <ul className={cn('m-0 grid list-none gap-4 p-0 md:grid-cols-2', qr && 'xl:grid-cols-3')}>
            {kinds.map((kind) => (
              <li
                key={kind.mode}
                className="flex flex-col rounded-lg border border-border bg-card p-5 text-left"
              >
                <div className="flex items-center gap-3">
                  <WhatsAppLogo mode={kind.mode} />
                  <Heading className="m-0 min-w-0 text-base font-semibold text-foreground">{kind.title}</Heading>
                </div>
                <p className="m-0 mt-3 text-sm text-muted-foreground">{kind.description}</p>
                <ul className="m-0 mt-4 flex list-none flex-col gap-2 border-t border-border p-0 pt-4 text-sm">
                  {kind.facts.map((fact) => (
                    <li key={fact} className="flex items-start gap-2">
                      <Icon name="check" className="mt-0.5 size-4! shrink-0 text-success" aria-hidden />
                      <span className="min-w-0">{fact}</span>
                    </li>
                  ))}
                  {kind.risk && (
                    <li className="flex items-start gap-2">
                      <Icon
                        name="exclamation-triangle"
                        className="mt-0.5 size-4! shrink-0 text-warning"
                        aria-hidden
                      />
                      <span className="min-w-0 font-medium">{kind.risk}</span>
                    </li>
                  )}
                </ul>
                <div className="mt-auto pt-5">
                  <Button
                    variant={kind.risk ? 'outline' : 'default'}
                    className="w-full"
                    aria-label={`Conectar ${kind.title}`}
                    disabled={full || (kind.mode === 'QR' ? !qr : !signup)}
                    onClick={() => setMode(kind.mode)}
                  >
                    Conectar
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <p className="m-0 text-xs text-muted-foreground">{qr ? COST_WITH_QR : COST}</p>
        </>
      )}
      {mode === 'QR' && (
        <ConnectQrModal
          onClose={() => setMode(null)}
          onConnected={(connection) => {
            setMode(null);
            onConnected(connection);
          }}
        />
      )}
      {mode && mode !== 'QR' && signup && (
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
    // Entrar pelo WhatsApp Business, sem Facebook, só aparece quando a Meta libera (teste fechado) e na coexistência.
    phone
      ? 'Entre com o Facebook de quem administra a empresa ou, se a janela oferecer, continue com o WhatsApp Business.'
      : 'Entre com o Facebook de quem administra a empresa.',
    'Confirme o acesso do Orvya, o nosso aplicativo na Meta.',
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
