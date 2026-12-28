import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banner,
  Button,
  Checkbox,
  Field,
  FormStack,
  Icon,
  Modal,
  ModalActions,
  Spinner,
  TextInput,
  type IconName,
} from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { keys, type Connection, type QrPairing } from './api';

/** O que mais leva a banimento e o que o Orvya já faz, no aceite antes de conectar e nos cuidados do número. */
const CARE: { title: string; icon: IconName; items: string[] }[] = [
  {
    title: 'O que mais leva a banimento',
    icon: 'exclamation-triangle',
    items: [
      'Escrever primeiro para quem não conhece o número ou não espera a mensagem.',
      'Mandar o mesmo texto para muitas pessoas.',
      'Ser bloqueado ou denunciado por quem recebe.',
      'Usar um chip novo, ou conectar e desconectar várias vezes.',
      'Usar o mesmo número em outros programas não oficiais.',
    ],
  },
  {
    title: 'O que o Orvya faz para reduzir o risco',
    icon: 'check',
    items: [
      'Só responde a quem já escreveu para o número: não inicia conversas nem faz disparos.',
      'Envia uma mensagem por vez, com intervalo variado, e limita os envios por hora e por dia.',
      'Usa limites mais baixos nas duas primeiras semanas.',
      'Não deixa a IA responder sozinha: ela sugere, e uma pessoa envia.',
      'Se o WhatsApp restringir o número, avisa os administradores e segura os envios.',
    ],
  },
  {
    title: 'O que cabe ao escritório',
    icon: 'mobile',
    items: [
      'Abra o WhatsApp no celular pelo menos uma vez por semana, ou a conexão cai.',
      'Mantenha a confirmação em duas etapas ligada no celular.',
      'Em caso de restrição, não desconecte nem conecte de novo: espere o prazo.',
      'Não conecte conta com selo de verificação azul: há relatos de restrição logo na leitura do código.',
    ],
  },
];

export function BanCare() {
  return (
    <div className="flex flex-col gap-4">
      {CARE.map(({ title, icon, items }) => (
        <section key={title} aria-label={title}>
          <h3 className="m-0 mb-2 text-sm font-semibold">{title}</h3>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
            {items.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <Icon name={icon} className="mt-0.5 size-4! shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0">{item}</span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const STEPS = [
  'No celular do número, abra o WhatsApp.',
  'Toque em Configurações (ou nos três pontos) e em Aparelhos conectados.',
  'Toque em Conectar um aparelho e aponte a câmera para o código.',
];

/** Conectar por QR Code: primeiro os riscos e o aceite; depois o código, até o celular confirmar. */
export function ConnectQrModal({
  reconnect,
  onClose,
  onConnected,
}: {
  /** Número que perdeu a conexão, para voltar com as mesmas conversas e configurações. */
  reconnect?: Connection;
  onClose: () => void;
  onConnected: (connection: Connection) => void;
}) {
  const qc = useQueryClient();
  const [accepted, setAccepted] = useState(false);
  const [groups, setGroups] = useState(reconnect?.groupsEnabled ?? false);
  const [pairingId, setPairingId] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: () =>
      api.post<QrPairing>('/whatsapp/qr', { accepted, groups, connectionId: reconnect?.id ?? null }),
    onSuccess: (pairing) => {
      qc.setQueryData(keys.pairing(pairing.id), pairing);
      setPairingId(pairing.id);
    },
  });
  const poll = useQuery({
    queryKey: keys.pairing(pairingId ?? ''),
    queryFn: ({ signal }) => api.get<QrPairing>(`/whatsapp/qr/${pairingId}`, undefined, { signal }),
    enabled: !!pairingId,
    retry: false,
    // O código muda a cada 20 segundos.
    refetchInterval: (query) =>
      query.state.error || ['CONNECTED', 'FAILED'].includes(query.state.data?.state ?? '') ? false : 3000,
  });
  const pairing = pairingId ? poll.data : undefined;
  const connection = pairing?.state === 'CONNECTED' ? pairing.connection : null;
  const failed = pairing?.state === 'FAILED' || poll.isError;
  const finish = () => {
    void qc.invalidateQueries({ queryKey: keys.connections });
    void qc.invalidateQueries({ queryKey: keys.summary });
    if (connection) onConnected(connection);
  };
  const close = () => {
    if (connection) return finish();
    // Pareamento largado no meio: o serviço para de gerar códigos.
    if (pairingId) void api.del(`/whatsapp/qr/${pairingId}`).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: keys.connections });
    onClose();
  };

  if (!pairing)
    return (
      <Modal
        open
        size="medium"
        onClose={close}
        dismissible={!start.isPending}
        title={reconnect ? `Conectar ${reconnect.name} de novo` : 'Conectar por QR Code'}
        footer={
          <ModalActions
            onCancel={close}
            cancelDisabled={start.isPending}
            confirmLabel="Gerar QR Code"
            loading={start.isPending}
            disabled={!accepted}
            onConfirm={() => start.mutate()}
          />
        }
      >
        <FormStack>
          <Banner tone="danger" title="Esta conexão não é oficial, e o número pode ser banido.">
            O WhatsApp não permite programas conectados desta forma. Ele pode restringir ou banir o número por
            um tempo ou para sempre, mesmo com pouco uso, e nenhum cuidado elimina esse risco. Se o número é
            importante para o escritório, use a Coexistência, que é oficial.
          </Banner>
          <BanCare />
          <Checkbox
            checked={groups}
            onCheckedChange={(v) => setGroups(v === true)}
            label="Trazer também os grupos. Quem atende o número passa a ver as conversas deles."
          />
          <Checkbox
            checked={accepted}
            onCheckedChange={(v) => setAccepted(v === true)}
            label="Li os riscos e sei que o número pode ser restrito ou banido pelo WhatsApp."
          />
          {start.isError && (
            <Banner tone="danger" title="Não foi possível gerar o código.">
              {errorMessage(start.error)}
            </Banner>
          )}
        </FormStack>
      </Modal>
    );

  return (
    <Modal
      open
      size="medium"
      onClose={close}
      title={connection ? 'WhatsApp conectado' : 'Leia o código com o celular'}
      footer={
        connection ? (
          <Button onClick={finish}>Continuar</Button>
        ) : failed && (pairing.canRetry || poll.isError) ? (
          <ModalActions
            onCancel={close}
            confirmLabel="Gerar outro código"
            loading={start.isPending}
            onConfirm={() => start.mutate()}
          />
        ) : (
          <Button variant="outline" onClick={close}>
            {failed ? 'Fechar' : 'Cancelar'}
          </Button>
        )
      }
    >
      <FormStack>
        {connection ? (
          <Banner tone="success" title={`${connection.displayPhone} está no Orvya.`}>
            As conversas dos últimos 6 meses chegam aos poucos. Deixe o celular ligado e com internet na
            próxima meia hora.
          </Banner>
        ) : failed ? (
          <>
            <Banner tone="warning" title="O número não foi conectado.">
              {poll.isError ? errorMessage(poll.error) : pairing.message}
            </Banner>
            {start.isError && <Banner tone="danger">{errorMessage(start.error)}</Banner>}
          </>
        ) : (
          <>
            <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-start">
              {/* Fundo branco também no tema escuro: a câmera precisa do contraste. */}
              <div className="flex size-60 shrink-0 items-center justify-center rounded-lg border border-border bg-white p-2">
                {pairing.qr ? (
                  <img src={pairing.qr} alt="QR Code para conectar o WhatsApp" className="size-full" />
                ) : (
                  <Spinner aria-label="Gerando o código" />
                )}
              </div>
              <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label="Passos no celular">
                {STEPS.map((step, n) => (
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
            </div>
            <p role="status" className="m-0 text-sm text-muted-foreground">
              {pairing.qr
                ? 'O código se renova sozinho. Esta tela avança quando o celular confirmar.'
                : 'Gerando o código ou esperando o celular…'}
            </p>
            {pairing.state === 'SCAN' && <PhoneCode id={pairing.id} />}
          </>
        )}
      </FormStack>
    </Modal>
  );
}

/** Sem câmera: o WhatsApp do celular aceita um código de oito letras no lugar do QR Code. */
function PhoneCode({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const ask = useMutation({
    mutationFn: () => api.post<{ code: string }>(`/whatsapp/qr/${id}/code`, { phone: phone.trim() }),
  });
  if (!open)
    return (
      <Button variant="link" size="inline" className="self-start" onClick={() => setOpen(true)}>
        Conectar com o número, sem câmera
      </Button>
    );
  if (ask.data)
    return (
      <Banner tone="gray" title={`Código: ${ask.data.code.replace(/(.{4})(?=.)/, '$1-')}`}>
        No celular, em Conectar um aparelho, toque em Conectar com número de telefone e digite este código.
      </Banner>
    );
  return (
    <Field
      label="Celular do WhatsApp"
      htmlFor="qr-phone"
      error={
        ask.isError
          ? (ask.error instanceof ApiError && ask.error.fieldErrors.phone) || errorMessage(ask.error)
          : null
      }
    >
      <div className="flex gap-2">
        <TextInput
          id="qr-phone"
          type="tel"
          value={phone}
          maxLength={40}
          placeholder="(11) 90000-0000"
          invalid={ask.isError}
          onChange={(e) => {
            setPhone(e.target.value);
            ask.reset();
          }}
        />
        <Button
          variant="outline"
          loading={ask.isPending}
          disabled={phone.replace(/\D/g, '').length < 10}
          onClick={() => ask.mutate()}
        >
          Pedir código
        </Button>
      </div>
    </Field>
  );
}
