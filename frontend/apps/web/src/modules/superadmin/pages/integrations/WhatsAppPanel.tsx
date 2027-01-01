import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Banner,
  Button,
  Card,
  Field,
  FormModal,
  MultiAutocomplete,
  RadioGroup,
  TextInput,
  useConfirm,
  useToast,
  type AcOption,
} from '@orvya/ui';
import { api, ApiError, errorMessage } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useSaPerms, type AdminPage } from '../../ui';
import {
  code,
  useIntegrationMutation,
  useIntegrationTest,
  type IntegrationTest,
  type WhatsAppPlatformView,
} from './shared';

type Release = WhatsAppPlatformView['release'];
type Office = WhatsAppPlatformView['tenants'][number];

const RELEASE: Record<Release, string> = {
  OFF: 'Desligado para todos',
  SELECTED: 'Só os escritórios escolhidos',
  ALL: 'Todos os escritórios com a função no plano',
};

const releaseRows = ({ release, tenants }: { release: Release; tenants: Office[] }): [string, string][] => [
  ['Liberação', RELEASE[release]],
  ...(release === 'SELECTED'
    ? [['Escritórios', tenants.map((t) => t.name).join(', ') || 'Nenhum'] as [string, string]]
    : []),
];

const lastTestText = (last: WhatsAppPlatformView['lastTest']) =>
  last ? `${last.ok ? 'Aprovado' : (last.error ?? 'Falhou')} · ${dateTime(last.at)}` : 'Nunca testado';

const officeOption = (t: Office): AcOption => ({ id: t.id, label: t.name });

/** Aplicativo da Meta das conversas do CRM: credenciais, liberação por escritório e números conectados. */
export function WhatsAppPanel({ view, test }: { view: WhatsAppPlatformView; test: IntegrationTest }) {
  const perms = useSaPerms();
  const [editing, setEditing] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const seen = view.appWebhook;
  const own = seen?.url === view.callbackUrl;
  const take = useMutation({
    mutationFn: () => api.post('/superadmin/integrations/whatsapp/webhook'),
    onMutate: () => toast.loading('Trocando o endereço na Meta…'),
    onSuccess: (_r, _v, id) => toast.success('O Orvya recebe todos os eventos do aplicativo.', { id }),
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
    // Na falha, a API pode ter lido o endereço atual.
    onSettled: () => qc.invalidateQueries({ queryKey: ['sa', 'integrations'] }),
  });
  return (
    <>
      <Card
        title="Configuração"
        rows={[
          ['Situação', view.configured ? 'Configurada' : 'Não configurada'],
          ...releaseRows(view),
          ['ID do aplicativo', code(view.appId)],
          ['ID da configuração de login', code(view.configId)],
          ['Chave secreta do aplicativo', view.secretMasked ?? '—'],
          [
            'Chave da transcrição de áudio',
            view.transcriptionMasked ?? 'Não configurada: os áudios só tocam',
          ],
          ['URL dos eventos', code(view.callbackUrl)],
          [
            'Quem recebe os eventos do aplicativo',
            !seen ? (
              'Ainda não conferido: teste as credenciais'
            ) : own ? (
              `Orvya · conferido em ${dateTime(seen.at)}`
            ) : seen.url ? (
              <>Outro sistema: {code(seen.url)}</>
            ) : (
              'Ninguém'
            ),
          ],
          ['Último teste', lastTestText(view.lastTest)],
        ]}
        footer={
          perms.canWrite && (
            <>
              <Button onClick={() => setEditing(true)}>Configurar</Button>
              {view.configured && (
                <Button variant="outline" loading={test.pending} onClick={() => test.run(undefined)}>
                  Testar credenciais
                </Button>
              )}
              {view.configured && !own && (
                <Button
                  variant="outline"
                  loading={take.isPending}
                  onClick={async () => {
                    if (
                      await confirm({
                        title: 'Receber todos os eventos no Orvya?',
                        message:
                          'O endereço geral do aplicativo na Meta passa a ser o do Orvya. Os números já conectados continuam funcionando.',
                        warning:
                          'O endereço usado hoje deixa de receber os eventos. Outro sistema no mesmo aplicativo, como o ODSign, fica sem as confirmações de entrega e as respostas do WhatsApp dele.',
                        confirmLabel: 'Receber no Orvya',
                        danger: true,
                      })
                    )
                      take.mutate();
                  }}
                >
                  Receber eventos no Orvya
                </Button>
              )}
            </>
          )
        }
      />
      <Card
        title="Números dos escritórios"
        rows={[
          ['Conectados', String(view.connections.active)],
          ['Para reconectar', String(view.connections.reconnect)],
          [
            'Último evento recebido',
            view.connections.lastEventAt ? dateTime(view.connections.lastEventAt) : 'Nenhum ainda',
          ],
        ]}
      />
      {view.qr && <QrCard qr={view.qr} />}
      {editing && <WhatsAppModal view={view} onClose={() => setEditing(false)} />}
    </>
  );
}

type QrView = NonNullable<WhatsAppPlatformView['qr']>;

/** Conexão por QR Code (WAHA): não é oficial, e por isso tem liberação própria. */
function QrCard({ qr }: { qr: QrView }) {
  const perms = useSaPerms();
  const test = useIntegrationTest('/superadmin/integrations/whatsapp/qr/test');
  const [editing, setEditing] = useState(false);
  return (
    <>
      <Card
        title="Conexão por QR Code (não oficial)"
        rows={[
          [
            'Situação',
            qr.configured ? 'Configurado' : 'Desligado: falta a WAHA_API_KEY no .env e o serviço waha no ar',
          ],
          ...releaseRows(qr),
          ['Números conectados', String(qr.connections.active)],
          ['Para reconectar', String(qr.connections.reconnect)],
          ['Com restrição do WhatsApp', String(qr.connections.restricted)],
          ['Último teste', lastTestText(qr.lastTest)],
        ]}
        footer={
          perms.canWrite &&
          qr.configured && (
            <>
              <Button onClick={() => setEditing(true)}>Escolher quem pode usar</Button>
              <Button variant="outline" loading={test.pending} onClick={() => test.run(undefined)}>
                Testar serviço
              </Button>
            </>
          )
        }
      />
      {editing && <QrReleaseModal qr={qr} onClose={() => setEditing(false)} />}
    </>
  );
}

function QrReleaseModal({ qr, onClose }: { qr: QrView; onClose: () => void }) {
  const [release, setRelease] = useState(qr.release);
  const [tenants, setTenants] = useState(() => qr.tenants.map(officeOption));
  const save = useIntegrationMutation(
    () => api.put('/superadmin/integrations/whatsapp/qr', { release, tenantIds: tenants.map((t) => t.id) }),
    { loading: 'Salvando…', success: 'Liberação salva.', onDone: onClose },
  );
  return (
    <FormModal
      open
      onClose={onClose}
      title="Quem pode conectar por QR Code"
      confirmLabel="Salvar"
      loading={save.isPending}
      onConfirm={() => save.mutate()}
    >
      <Banner tone="warning" title="O WhatsApp pode banir os números conectados assim.">
        A conexão contraria os Termos do WhatsApp. Libere só para quem não consegue usar a oficial. Cada
        administrador lê os riscos e confirma antes de conectar.
      </Banner>
      <ReleaseFields
        release={release}
        onRelease={setRelease}
        tenants={tenants}
        onTenants={setTenants}
        officesLabel="Escritórios liberados para o QR Code"
      />
    </FormModal>
  );
}

const loadOffices = async (q: string): Promise<AcOption[]> =>
  (await api.get<AdminPage<Office>>('/superadmin/tenants', { q, pageSize: 20 })).data.map(officeOption);

/** Quem pode usar: ninguém, os escritórios escolhidos na busca ou todos. */
function ReleaseFields({
  release,
  onRelease,
  tenants,
  onTenants,
  officesLabel,
  error,
}: {
  release: Release;
  onRelease: (release: Release) => void;
  tenants: AcOption[];
  onTenants: (tenants: AcOption[]) => void;
  officesLabel: string;
  error?: string;
}) {
  return (
    <>
      <Field label="Quem pode usar">
        <RadioGroup<Release>
          vertical
          value={release}
          onChange={onRelease}
          options={(['OFF', 'SELECTED', 'ALL'] as const).map((value) => ({ value, label: RELEASE[value] }))}
        />
      </Field>
      {release === 'SELECTED' && (
        <Field label="Escritórios" error={error}>
          <MultiAutocomplete
            aria-label={officesLabel}
            values={tenants}
            onChange={onTenants}
            load={loadOffices}
            placeholder="Digite para procurar"
          />
        </Field>
      )}
    </>
  );
}

function WhatsAppModal({ view, onClose }: { view: WhatsAppPlatformView; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [appId, setAppId] = useState(view.appId ?? '');
  const [configId, setConfigId] = useState(view.configId ?? '');
  const [appSecret, setAppSecret] = useState('');
  const [transcriptionKey, setTranscriptionKey] = useState('');
  const [release, setRelease] = useState(view.release);
  const [tenants, setTenants] = useState(() => view.tenants.map(officeOption));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: () =>
      api.put('/superadmin/integrations/whatsapp', {
        appId: appId.trim(),
        configId: configId.trim(),
        appSecret: appSecret.trim() || null,
        transcriptionKey: transcriptionKey.trim() || null,
        release,
        tenantIds: tenants.map((t) => t.id),
      }),
    onMutate: () => toast.loading('Salvando…'),
    onSuccess: (_r, _v, id) => {
      toast.success('Configuração salva.', { id });
      void qc.invalidateQueries({ queryKey: ['sa', 'integrations'] });
      onClose();
    },
    onError: (e, _v, id) => {
      if (e instanceof ApiError) setErrors(e.fieldErrors);
      toast.error(errorMessage(e), { id });
    },
  });
  return (
    <FormModal
      open
      onClose={onClose}
      title="Configurar o WhatsApp dos escritórios"
      confirmLabel="Salvar"
      loading={save.isPending}
      disabled={!appId.trim() || !configId.trim() || (!view.secretMasked && !appSecret.trim())}
      onConfirm={() => save.mutate()}
    >
      <Field
        label="ID do aplicativo"
        required
        htmlFor="wa-app"
        error={errors.appId}
        hint="No painel da Meta, no topo da página do aplicativo."
      >
        <TextInput
          id="wa-app"
          inputMode="numeric"
          autoComplete="off"
          value={appId}
          invalid={!!errors.appId}
          onChange={(e) => setAppId(e.target.value)}
        />
      </Field>
      <Field
        label="ID da configuração de login"
        required
        htmlFor="wa-config"
        error={errors.configId}
        hint="Login do Facebook para empresas › Configurações. Use uma só do Orvya."
      >
        <TextInput
          id="wa-config"
          inputMode="numeric"
          autoComplete="off"
          value={configId}
          invalid={!!errors.configId}
          onChange={(e) => setConfigId(e.target.value)}
        />
      </Field>
      <Field
        label="Chave secreta do aplicativo"
        required={!view.secretMasked}
        htmlFor="wa-secret"
        error={errors.appSecret}
        hint={
          view.secretMasked
            ? 'Deixe em branco para manter a atual.'
            : 'Guardada cifrada; nunca é exibida novamente.'
        }
      >
        <TextInput
          id="wa-secret"
          type="password"
          autoComplete="new-password"
          value={appSecret}
          invalid={!!errors.appSecret}
          onChange={(e) => setAppSecret(e.target.value)}
        />
      </Field>
      <Field
        label="Chave da transcrição de áudio (OpenAI)"
        htmlFor="wa-speech"
        error={errors.transcriptionKey}
        hint={
          view.transcriptionMasked
            ? 'Deixe em branco para manter a atual.'
            : 'Sem ela, os áudios só tocam, e o Orvya IA passa para a equipe quem manda áudio.'
        }
      >
        <TextInput
          id="wa-speech"
          type="password"
          autoComplete="new-password"
          value={transcriptionKey}
          invalid={!!errors.transcriptionKey}
          onChange={(e) => setTranscriptionKey(e.target.value)}
        />
      </Field>
      <ReleaseFields
        release={release}
        onRelease={setRelease}
        tenants={tenants}
        onTenants={setTenants}
        officesLabel="Escritórios liberados"
        error={errors.tenantIds}
      />
    </FormModal>
  );
}
