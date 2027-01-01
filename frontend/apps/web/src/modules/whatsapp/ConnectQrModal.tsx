import { useState, type ReactNode } from 'react';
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
} from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { Facts, Stage, StepMark } from '@/modules/connections/Stage';
import { keys, type Connection, type QrPairing } from './api';
import { IntroBody, StageTitle } from './ConnectIntro';
import { CareScene } from './ConnectScene';
import { QR_CARE } from './connectionModes';

/** Item de lista com o sinal de certo. */
export const CheckItem = ({ children }: { children: ReactNode }) => (
  <li className="flex items-start gap-2">
    <Icon name="check" className="mt-0.5 size-4! shrink-0 text-success" aria-hidden />
    <span className="min-w-0">{children}</span>
  </li>
);

/** Passos numerados. */
export const Steps = ({ label, steps }: { label: string; steps: string[] }) => (
  <ol className="m-0 flex list-none flex-col gap-3 p-0" aria-label={label}>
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
);

/** As boas práticas nas opções do número. */
export function QrCare() {
  return (
    <section aria-label="Boas práticas">
      <h3 className="m-0 mb-2 text-sm font-semibold">Boas práticas</h3>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
        {QR_CARE.map(({ title, text }) => (
          <CheckItem key={title}>{text}</CheckItem>
        ))}
      </ul>
    </section>
  );
}

const PHONE_STEPS = [
  'No celular do número, abra o WhatsApp.',
  'Toque em Configurações (ou nos três pontos) e em Aparelhos conectados.',
  'Toque em Conectar um aparelho e aponte a câmera para o código.',
];

/**
 * Conectar por QR Code: a apresentação da conexão (menos ao conectar de novo), o aviso com o aceite e o código, até o
 * celular confirmar.
 */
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
  const [intro, setIntro] = useState(!reconnect);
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
    // Oscilação da rede não encerra a espera: o celular pode estar confirmando. Desiste depois de seis falhas seguidas, ou
    // na primeira recusa.
    retry: (failures, error) => !(error instanceof ApiError && error.status < 500) && failures < 5,
    retryDelay: 3000,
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

  if (intro)
    return (
      <Modal
        open
        size="medium"
        onClose={close}
        title={<StageTitle mode="QR" />}
        footer={
          <ModalActions
            start={<StepMark step={1} total={3} />}
            onCancel={close}
            confirmLabel="Continuar"
            onConfirm={() => setIntro(false)}
          />
        }
      >
        <IntroBody mode="QR" />
      </Modal>
    );

  if (!pairing)
    return (
      <Modal
        open
        size="medium"
        onClose={close}
        dismissible={!start.isPending}
        title={<StageTitle mode="QR">{reconnect && `Conectar ${reconnect.name} de novo`}</StageTitle>}
        footer={
          <ModalActions
            start={!reconnect && <StepMark step={2} total={3} />}
            onCancel={reconnect ? close : () => setIntro(true)}
            cancelLabel={reconnect ? 'Cancelar' : 'Voltar'}
            cancelDisabled={start.isPending}
            confirmLabel="Gerar QR Code"
            loading={start.isPending}
            disabled={!accepted}
            onConfirm={() => start.mutate()}
          />
        }
      >
        <Stage scene={<CareScene />} lead="Siga as boas práticas para proteger o número e manter a conexão.">
          <Facts label="Boas práticas" facts={QR_CARE} />
          <Banner tone="info" title="Esta conexão não é oficial da Meta.">
            O WhatsApp pode restringir a conta, por um tempo ou de vez, principalmente em caso de uso abusivo
            ou diferente do usual. Se preferir uma conexão oficial, use o WhatsApp Business App Coex.
          </Banner>
          <div className="flex flex-col gap-3">
            <Checkbox
              checked={groups}
              onCheckedChange={(v) => setGroups(v === true)}
              label="Importar grupos"
            />
            <Checkbox
              checked={accepted}
              onCheckedChange={(v) => setAccepted(v === true)}
              label="Li e concordo com as orientações acima"
            />
          </div>
          {start.isError && (
            <Banner tone="danger" title="Não foi possível gerar o código.">
              {errorMessage(start.error)}
            </Banner>
          )}
        </Stage>
      </Modal>
    );

  return (
    <Modal
      open
      size="medium"
      onClose={close}
      title={
        <StageTitle mode="QR">{connection ? 'WhatsApp conectado' : 'Leia o código com o celular'}</StageTitle>
      }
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
          <>
            {!reconnect && !failed && <StepMark step={3} total={3} />}
            <Button variant="outline" onClick={close}>
              {failed ? 'Fechar' : 'Cancelar'}
            </Button>
          </>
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
              <Steps label="Passos no celular" steps={PHONE_STEPS} />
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
