import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Banner,
  Button,
  Card,
  DescriptionList,
  Field,
  MaskedInput,
  Modal,
  Spinner,
  TextInput,
} from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { dateTime, relative } from '@/lib/format';
import { ODS_KEY, odsData, useOds } from '../client';
import { SaveBar, useOdsConfirm } from '../ui';
import { Fields, HealthLine, Note, RunButton, SecretField, useMessageAction } from './shared';
import type { WaQrData } from './types';

/** Cuidados para não perder o número. */
const CARE = [
  'Use um número só para o ODSign, antigo, com chip e com uso normal, no WhatsApp Business, com nome, foto e recado preenchidos.',
  'Abra o WhatsApp no celular ao menos a cada 14 dias: sem isso, o WhatsApp desconecta os aparelhos conectados.',
  'Não desconecte e conecte de novo sem necessidade, e nunca durante um bloqueio temporário: espere ele acabar.',
  'Mantenha os limites baixos, sobretudo nas primeiras semanas: denúncias e mensagens sem resposta para quem não salvou o número são o que mais leva ao banimento.',
  'Os códigos para quem nunca falou com o número são o maior risco: a reserva pela Cloud API e pelo SMS evita que a pessoa fique sem o código.',
];

function capping(c: WaQrData['capping']) {
  if (!c?.totalQuota) return '—';
  const note =
    !c.cappingStatus || c.cappingStatus === 'NONE'
      ? ''
      : c.cappingStatus === 'CAPPED'
        ? ' · cota atingida'
        : ' · aviso do WhatsApp';
  return `${c.usedQuota ?? 0} de ${c.totalQuota}${note}`;
}

/** WhatsApp por QR Code: o número conectado, os freios, conectar, desconectar e a configuração com os limites. */
export function WaQr({ qr }: { qr: WaQrData }) {
  const { canWrite } = useOds();
  const { run, pending } = useMessageAction();
  const ask = useOdsConfirm();
  const [connecting, setConnecting] = useState(false);
  const connected = qr.status === 'WORKING';
  const logout = async () => {
    if (
      await ask({
        title: 'Desconectar o número?',
        body: [
          'O WhatsApp sai deste número no servidor e no celular (Dispositivos conectados), e as mensagens voltam para a Cloud API da Meta.',
          'Para usar o QR Code de novo, é preciso ler o QR Code outra vez. Evite desconectar e conectar várias vezes: isso conta contra o número.',
        ],
        confirm: 'Desconectar',
        danger: true,
      })
    )
      await run('POST', '/whatsapp/qr/desconectar');
  };
  return (
    <div className="grid items-start gap-5 xl:grid-cols-3">
      <div className="flex flex-col gap-5 xl:col-span-2">
        <Card
          title="Número conectado"
          footer={
            canWrite && (
              <div className="flex flex-wrap items-center gap-2">
                {!connected && (
                  <Button
                    disabled={!qr.configured}
                    title={
                      qr.configured ? undefined : 'Salve o endereço e a chave do WAHA antes de conectar.'
                    }
                    onClick={() => setConnecting(true)}
                  >
                    {qr.paired ? 'Conectar de novo' : 'Conectar pelo QR Code'}
                  </Button>
                )}
                {(qr.paired || connected) && (
                  <Button variant="outline" loading={pending} onClick={() => void logout()}>
                    Desconectar
                  </Button>
                )}
              </div>
            )
          }
        >
          <div className="flex flex-col gap-4">
            <Note>Um número comum do WhatsApp. Nada do que chega a ele é lido.</Note>
            <HealthLine
              tone={connected ? 'success' : 'warning'}
              label={qr.status_label}
              detail={
                <>
                  {qr.checked_at && (
                    <span title={dateTime(qr.checked_at)}>Conferido {relative(qr.checked_at)}</span>
                  )}
                  {qr.error && <span className="block text-destructive">{qr.error}</span>}
                </>
              }
            />
            {qr.number && (
              <DescriptionList
                items={[
                  ['Número', qr.number],
                  ['Nome do perfil', qr.name || '—'],
                  ['Cota do WhatsApp no ciclo', capping(qr.capping)],
                ]}
              />
            )}
            {qr.paused_until ? (
              <Banner
                tone="warning"
                title="Envios parados"
                action={<RunButton path="/whatsapp/qr/retomar">Retomar agora</RunButton>}
              >
                {qr.pause_reason} Até {dateTime(qr.paused_until)}, os códigos saem pela reserva. Os avisos
                esperam na fila por até 24 horas, e os de um envio em massa, por até 14 dias; o que passaria
                disso não sai, e quem enviou é avisado.
              </Banner>
            ) : (
              qr.limit_reached && (
                <Banner>{qr.limit_reached} Os avisos esperam na fila; os códigos saem pela reserva.</Banner>
              )
            )}
          </div>
        </Card>
        <QrSettings qr={qr} />
      </div>
      <Card title="Cuidados para não perder o número">
        <ul className="m-0 list-disc space-y-3 pl-5 text-sm text-muted-foreground">
          {CARE.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <div className="mt-4">
          <Note>
            Os Termos do WhatsApp não autorizam o uso automatizado de um número comum: o número pode ser
            banido a qualquer momento. A Cloud API da Meta continua configurada para voltar.
          </Note>
        </div>
      </Card>
      {connecting && <ConnectModal onClose={() => setConnecting(false)} />}
    </div>
  );
}

const FIELDS = ['api_url', 'session', 'webhook_url', 'hourly_limit', 'daily_limit', 'min_interval'] as const;
type QrField = (typeof FIELDS)[number];

function QrSettings({ qr }: { qr: WaQrData }) {
  const { canWrite } = useOds();
  const { run, pending, errors } = useMessageAction();
  const [draft, setDraft] = useState<Partial<Record<QrField, string>>>({});
  const [key, setKey] = useState<string | null>('');
  const saved = (f: QrField) => String(qr.settings[f] ?? '');
  const changed = FIELDS.filter((f) => draft[f] !== undefined && draft[f] !== saved(f));
  const keyChanged = key === null || key !== '';
  const reset = () => {
    setDraft({});
    setKey('');
  };
  const save = async () => {
    const ok = await run('PUT', '/whatsapp/qr', {
      ...Object.fromEntries(changed.map((f) => [f, draft[f]?.trim() || null])),
      ...(keyChanged ? { api_key: key } : {}),
    });
    if (ok) reset();
  };
  const field = (
    f: QrField,
    label: string,
    options: { hint?: string; placeholder?: string; min?: number } = {},
  ) => (
    <Field label={label} error={errors[f]} hint={options.hint}>
      <TextInput
        autoComplete="off"
        type={options.min ? 'number' : 'text'}
        min={options.min}
        placeholder={options.placeholder}
        value={draft[f] ?? saved(f)}
        onChange={(e) => setDraft((d) => ({ ...d, [f]: e.target.value }))}
      />
    </Field>
  );
  return (
    <Card
      title="Configuração do WAHA"
      footer={
        canWrite && (
          <SaveBar
            dirty={changed.length > 0 || keyChanged}
            loading={pending}
            onSave={() => void save()}
            onReset={reset}
          />
        )
      }
    >
      <Fields>
        <Note>
          O WAHA é o programa que mantém o número conectado. Roda no servidor do ODSign, sem acesso de fora.
        </Note>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('api_url', 'Endereço do WAHA', { placeholder: 'http://waha:3000' })}
          <SecretField
            label="Chave da API"
            stored={!!qr.settings.api_key}
            draft={key}
            onChange={setKey}
            error={errors.api_key}
            hint="A mesma configurada no WAHA, sem cifra."
          />
          {field('session', 'Sessão', { placeholder: 'odsign' })}
          {field('webhook_url', 'Endereço do webhook', {
            placeholder: qr.default_webhook_url,
            hint: 'Em branco, vale o endereço público do ODSign.',
          })}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {field('hourly_limit', 'Mensagens por hora', { min: 1 })}
          {field('daily_limit', 'Mensagens por dia', { min: 1 })}
          {field('min_interval', 'Intervalo entre avisos (s)', {
            min: 5,
            hint: 'Sorteado entre este valor e o dobro.',
          })}
        </div>
      </Fields>
    </Card>
  );
}

interface QrStatus {
  connection: WaQrData;
  /** Imagem do QR Code, só enquanto espera a leitura. */
  qr: string | null;
}

/** Conectar o número: o QR Code troca sozinho e a situação é relida a cada 5 segundos até conectar. */
function ConnectModal({ onClose }: { onClose: () => void }) {
  const client = useQueryClient();
  const [phone, setPhone] = useState('');
  const [image, setImage] = useState<string | null>(null);
  const start = useMutation({
    mutationFn: () => api.post<QrStatus>(odsData('/whatsapp/qr/conectar')),
  });
  const status = useQuery({
    queryKey: ['ods-qr', start.submittedAt],
    queryFn: ({ signal }) => api.get<QrStatus>(odsData('/whatsapp/qr/situacao'), undefined, { signal }),
    enabled: start.isSuccess,
    initialData: start.data,
    staleTime: 5000,
    refetchInterval: 5000,
    retry: false,
    gcTime: 0,
  });
  const code = useMutation({
    mutationFn: () => api.post<{ code: string }>(odsData('/whatsapp/qr/codigo'), { phone }),
  });
  const { mutate: connect } = start;
  useEffect(() => connect(), [connect]);
  const live = status.data;
  const state = live?.connection.status;
  useEffect(() => {
    if (!live) return;
    // Entre um QR Code e outro a imagem pode faltar: fica a última até a leitura.
    setImage((last) => live.qr ?? (state === 'SCAN_QR_CODE' ? last : null));
    if (state !== 'WORKING') return;
    void client.invalidateQueries({ queryKey: ODS_KEY });
    onClose();
  }, [live, state, client, onClose]);
  const error = start.error ?? code.error ?? status.error;
  const requestCode = () => {
    if (phone.trim() && !code.isPending) code.mutate();
  };
  return (
    <Modal
      open
      title="Conectar o WhatsApp"
      onClose={onClose}
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant="cancel" onClick={onClose}>
            Fechar
          </Button>
          {(start.isError || status.isError) && (
            <Button
              onClick={() => {
                setImage(null);
                code.reset();
                connect();
              }}
            >
              Tentar de novo
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <ol className="m-0 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>No celular do número, abra o WhatsApp › Dispositivos conectados › Conectar um aparelho.</li>
          <li>Aponte a câmera para o QR Code abaixo. Ele muda sozinho a cada poucos segundos.</li>
        </ol>
        <div className="grid place-items-center gap-2">
          {image ? (
            <img
              src={image}
              alt="QR Code para conectar o WhatsApp"
              className="size-64 rounded-lg border border-solid border-border bg-white p-2"
            />
          ) : (
            <div className="grid size-64 place-items-center rounded-lg bg-muted">
              {!start.isError && <Spinner />}
            </div>
          )}
          <p className="m-0 text-sm text-muted-foreground" aria-live="polite">
            {live?.connection.status_label ?? (start.isError ? 'Não conectado' : 'Iniciando a conexão…')}
          </p>
        </div>
        {error && <Banner tone="danger">{errorMessage(error)}</Banner>}
        <section className="flex flex-col gap-3 border-0 border-t border-solid border-border pt-5">
          <p className="m-0 text-sm text-muted-foreground">
            Sem câmera? Use o código de pareamento: no celular, Conectar com número de telefone.
          </p>
          <Field label="Número do WhatsApp">
            <div className="flex flex-wrap gap-2">
              <div className="min-w-48 flex-1">
                <MaskedInput
                  mask="phoneWithDdi"
                  aria-label="Número do WhatsApp"
                  value={phone}
                  onChange={setPhone}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') requestCode();
                  }}
                />
              </div>
              <Button
                variant="outline"
                loading={code.isPending}
                disabled={!phone.trim()}
                onClick={requestCode}
              >
                Gerar código
              </Button>
            </div>
          </Field>
          {code.data && (
            <p className="m-0 font-mono text-2xl tracking-widest" aria-live="polite">
              {code.data.code}
            </p>
          )}
        </section>
      </div>
    </Modal>
  );
}
