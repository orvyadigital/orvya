import { useState } from 'react';
import {
  Banner,
  Button,
  Card,
  Disclosure,
  Field,
  RadioGroup,
  Segmented,
  Select,
  Switch,
  TextInput,
} from '@orvya/ui';
import { dateTime, relative } from '@/lib/format';
import { useOds } from '../client';
import { SaveBar, useOdsConfirm } from '../ui';
import {
  CopyField,
  Fields,
  HealthLine,
  Note,
  RunButton,
  SecretField,
  useCredentials,
  useMessageAction,
} from './shared';
import type { WaConnectionData, WaMetaBusiness, WaMethod, WaPageProps } from './types';
import { WaQr } from './WaQr';

const METHODS: { value: WaMethod; label: string; description: string }[] = [
  {
    value: 'cloud',
    label: 'Cloud API da Meta',
    description: 'Oficial, com os modelos aprovados pela Meta, botões e a assinatura pelo WhatsApp.',
  },
  {
    value: 'qr',
    label: 'QR Code (número comum)',
    description:
      'As mesmas mensagens como mensagens comuns, por um número conectado pelo QR Code. Sem a assinatura pelo WhatsApp.',
  },
];
const SAVE_FIRST = 'Salve antes de testar: o teste usa as credenciais salvas.';

type Health = { label: string; tone: 'success' | 'danger' | 'warning' | 'neutral'; detail: string };
function health(c: WaConnectionData): Health {
  if (!c.active)
    return c.env
      ? {
          label: 'Definida no servidor',
          tone: 'neutral',
          detail: 'Desligada no painel; valem as credenciais do servidor do ODSign.',
        }
      : { label: 'Desligada', tone: 'neutral', detail: 'Sem configuração ativa.' };
  if (c.last_test_ok) return { label: 'Funcionando', tone: 'success', detail: 'O último teste deu certo.' };
  if (c.last_test_ok === false)
    return {
      label: 'Falhou no último teste',
      tone: 'danger',
      detail: c.last_error || 'Sem o motivo da falha.',
    };
  return { label: 'Não testada', tone: 'warning', detail: 'Ativa, mas ainda sem teste.' };
}

/** Conexão do WhatsApp: o método em uso (um por vez), as credenciais, o teste e o webhook. */
export function WaConnection({
  connection: c,
  qr,
  method,
}: Pick<WaPageProps, 'connection' | 'qr' | 'method'>) {
  const { canWrite } = useOds();
  const { run, pending } = useMessageAction();
  const ask = useOdsConfirm();
  const [chosen, setChosen] = useState<WaMethod | null>(null);
  // O ODSign conta uma vez só o que impediu a volta da Meta: fica aqui enquanto a página estiver aberta.
  const [error] = useState(c.meta.error);
  const [how, setHow] = useState<'manual' | 'meta'>(
    c.meta.in_use || c.meta.choices || error ? 'meta' : 'manual',
  );
  const view = chosen ?? method;
  const use = async (m: WaMethod) => {
    const ok = await ask({
      title: m === 'qr' ? 'Enviar pelo número do QR Code?' : 'Voltar para a Cloud API da Meta?',
      body:
        m === 'qr'
          ? [
              'Códigos, convites, lembretes e avisos de todas as contas passam a sair como mensagens comuns pelo número conectado. A assinatura pelo WhatsApp deixa de ser oferecida e os envelopes com ela recebem o convite com o link.',
              'Os Termos do WhatsApp não autorizam o uso automatizado de um número comum: ele pode ser banido. Os códigos que não saírem pelo número vão pela Cloud API, se estiver pronta, ou por SMS.',
              'Para voltar, escolha a Cloud API da Meta aqui mesmo.',
            ]
          : [
              'As mensagens voltam a sair pelos modelos da Cloud API da Meta. O número do QR Code continua conectado.',
            ],
      confirm: m === 'qr' ? 'Usar o QR Code' : 'Usar a Cloud API',
    });
    if (ok && (await run('PUT', '/whatsapp/qr', { active: m === 'qr' }))) setChosen(null);
  };
  const unpaired = view === 'qr' && !qr.paired;
  return (
    <div className="flex flex-col gap-5">
      <Card
        title="Método de conexão"
        footer={
          view !== method &&
          canWrite && (
            <Button
              loading={pending}
              disabled={unpaired}
              title={unpaired ? 'Conecte o número pelo QR Code antes.' : undefined}
              onClick={() => void use(view)}
            >
              {view === 'qr' ? 'Usar o QR Code' : 'Usar a Cloud API'}
            </Button>
          )
        }
      >
        <p className="m-0 mb-4 text-sm text-muted-foreground">
          Um por vez: todas as mensagens do WhatsApp saem pelo método em uso.
        </p>
        <RadioGroup
          variant="cards"
          ariaLabel="Método de conexão"
          value={view}
          onChange={setChosen}
          options={METHODS.map((m) => (m.value === method ? { ...m, label: `${m.label} · em uso` } : m))}
        />
      </Card>
      {view === 'qr' ? (
        <WaQr qr={qr} />
      ) : (
        <>
          <div>
            <Segmented
              ariaLabel="Como conectar a Cloud API"
              value={how}
              onChange={setHow}
              options={[
                { value: 'manual', label: 'Manual' },
                { value: 'meta', label: 'Pela tela da Meta' },
              ]}
            />
          </div>
          <CloudApi key={how} connection={c} how={how} error={error} />
        </>
      )}
    </div>
  );
}

function CloudApi({
  connection: c,
  how,
  error,
}: {
  connection: WaConnectionData;
  how: 'manual' | 'meta';
  error: string | null;
}) {
  const form = useCredentials(c.credentials, c.active, 'whatsapp');
  const h = health(c);
  return (
    <div className="grid items-start gap-5 xl:grid-cols-3">
      <div className="flex flex-col gap-5 xl:col-span-2">
        {how === 'manual' ? (
          <ManualCredentials connection={c} form={form} />
        ) : (
          <MetaApp connection={c} form={form} error={error} />
        )}
      </div>
      <div className="flex flex-col gap-5">
        <Card
          title="Saúde da conexão"
          footer={
            <RunButton path="/integracoes/whatsapp/testar" reason={form.dirty ? SAVE_FIRST : null}>
              Testar conexão
            </RunButton>
          }
        >
          <HealthLine tone={h.tone} label={h.label} detail={h.detail} testedAt={c.tested_at} />
          <div className="mt-4">
            <Note>
              {form.dirty
                ? SAVE_FIRST
                : 'O teste confere o token, a conta e o número e relê os números e os modelos na Meta.'}
            </Note>
          </div>
        </Card>
        <Webhook connection={c} dirty={form.dirty} />
      </div>
    </div>
  );
}

type CredentialsForm = ReturnType<typeof useCredentials>;

/** Campo comum (sem segredo) de uma credencial. */
function CredentialField({
  form,
  name,
  label,
  hint,
  numeric,
  placeholder,
}: {
  form: CredentialsForm;
  name: string;
  label: string;
  hint?: string;
  numeric?: boolean;
  placeholder?: string;
}) {
  return (
    <Field label={label} hint={hint} error={form.errors[`credentials.${name}`]}>
      <TextInput
        autoComplete="off"
        inputMode={numeric ? 'numeric' : undefined}
        placeholder={placeholder}
        value={form.text(name)}
        onChange={(e) => form.set(name, e.target.value)}
      />
    </Field>
  );
}

function ManualCredentials({ connection: c, form }: { connection: WaConnectionData; form: CredentialsForm }) {
  const { canWrite } = useOds();
  const ask = useOdsConfirm();
  const impact = c.env_available
    ? 'As credenciais desta tela deixam de valer e o envio volta para o WhatsApp configurado no servidor do ODSign (outra conta ou outro número, se ele for diferente).'
    : 'Sem WhatsApp configurado no servidor do ODSign, nada mais sai pelo WhatsApp: códigos de confirmação, convites, lembretes e avisos dos envelopes de todas as contas, até você ligar de novo.';
  const save = async () => {
    if (c.active && !form.active) {
      const ok = await ask({
        title: 'Desligar o WhatsApp no painel?',
        body: [impact, 'As credenciais continuam salvas; para voltar, ligue de novo e salve.'],
        confirm: 'Desligar',
        danger: true,
      });
      if (!ok) return;
    } else if (c.active && form.removing) {
      const ok = await ask({
        title: 'Remover a credencial guardada?',
        body: [
          'O WhatsApp está ligado: sem o token, nada sai por ele; sem o segredo do app, os avisos de entrega deixam de ser aceitos.',
          'O valor não volta. Para desfazer, é preciso colar a credencial de novo.',
        ],
        confirm: 'Remover e salvar',
        danger: true,
      });
      if (!ok) return;
    }
    await form.save();
  };
  return (
    <Card
      title="Credenciais"
      footer={
        canWrite && (
          <SaveBar
            dirty={form.dirty}
            loading={form.pending}
            onSave={() => void save()}
            onReset={form.reset}
          />
        )
      }
    >
      <Fields>
        <Note>Um único WhatsApp da plataforma, usado por todas as contas: ninguém conecta o próprio.</Note>
        <div>
          <Switch
            checked={form.active}
            disabled={!canWrite}
            onChange={form.setActive}
            label="Ativa no painel"
          />
          <Note tone={form.errors.active ? 'danger' : undefined}>
            {form.errors.active ??
              (form.active
                ? 'Usa as credenciais abaixo no lugar das do servidor.'
                : c.env_available
                  ? 'Desligada: usa o WhatsApp configurado no servidor do ODSign.'
                  : 'Desligada: não há WhatsApp configurado no servidor do ODSign.')}
          </Note>
        </div>
        <SecretField
          label="Token de acesso (usuário do sistema)"
          hint="Token permanente do Gerenciador de Negócios da Meta, com whatsapp_business_management e whatsapp_business_messaging (e business_management)."
          {...form.secret('token')}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <CredentialField form={form} name="waba_id" label="ID da conta WhatsApp Business" numeric />
          <CredentialField
            form={form}
            name="phone_number_id"
            label="ID do número que envia"
            numeric
            hint="Depois do teste, troque o número em Visão geral › Números conectados."
          />
          <CredentialField form={form} name="app_id" label="ID do app (Meta for Developers)" numeric />
          <SecretField
            label="Segredo do app"
            hint="Confere se os avisos recebidos vieram mesmo da Meta."
            {...form.secret('app_secret')}
          />
          <SecretField
            label="Token de verificação do webhook"
            regenerates
            hint="Em branco, é gerado ao salvar."
            {...form.secret('verify_token')}
          />
          <CredentialField form={form} name="api_version" label="Versão da Graph API" placeholder="v27.0" />
        </div>
        <Note>
          Os segredos guardados não aparecem. Em branco, continuam como estão. Ficam cifrados no banco.
        </Note>
      </Fields>
    </Card>
  );
}

/** Entrar com o Facebook de quem administra o portfólio, na tela da Meta, que devolve a pessoa a esta página. */
function MetaEntry({ meta, dirty }: { meta: WaConnectionData['meta']; dirty: boolean }) {
  const { canWrite } = useOds();
  const { run, pending } = useMessageAction();
  const reason = dirty
    ? 'Salve o aplicativo antes de conectar.'
    : meta.ready
      ? null
      : 'Preencha e salve os dados do aplicativo antes de conectar.';
  const enter = async () => {
    const result = await run('POST', '/whatsapp/meta/conectar', undefined, { silent: true });
    if (result?.location?.startsWith('https://')) window.location.assign(result.location);
  };
  return (
    <Card
      title="Entrar com a Meta"
      footer={
        canWrite && (
          <Button
            loading={pending}
            disabled={!!reason}
            title={reason ?? undefined}
            onClick={() => void enter()}
          >
            Continuar na Meta
          </Button>
        )
      }
    >
      <Banner
        tone={meta.in_use ? 'success' : 'info'}
        title={
          meta.in_use
            ? 'Conectado pela tela da Meta'
            : meta.ready
              ? 'Pronto para conectar'
              : 'Falta o aplicativo'
        }
      >
        {meta.in_use
          ? 'Para trocar o número ou renovar o acesso, conecte de novo.'
          : (reason ??
            'Entre com o Facebook de quem administra o portfólio e escolha o número. As credenciais em uso só são trocadas no fim, depois de as novas responderem na Meta.')}
      </Banner>
    </Card>
  );
}

/** Na volta da Meta: o número que passa a enviar e o usuário do sistema dono do token. */
function MetaNumber({ connection: c, choices }: { connection: WaConnectionData; choices: WaMetaBusiness[] }) {
  const { canWrite } = useOds();
  const { run, pending } = useMessageAction();
  const numbers = choices.flatMap((business) => business.numbers.map((n) => ({ ...n, business })));
  const [picked, setPicked] = useState<string | null>(
    () =>
      numbers.find((n) => n.id === c.phone_number_id)?.id ?? (numbers.length === 1 ? numbers[0].id : null),
  );
  // A escolha vale para o portfólio do número: trocado o número por um de outro, volta ao padrão.
  const [owner, setOwner] = useState<{ business: string; user: string } | null>(null);
  const business = numbers.find((n) => n.id === picked)?.business;
  const user = owner && owner.business === business?.id ? owner.user : '';
  return (
    <Card
      title="Escolha o número"
      footer={
        canWrite && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="outline"
              disabled={pending}
              onClick={() =>
                void run('DELETE', '/whatsapp/meta', undefined, { success: 'Conexão cancelada.' })
              }
            >
              Cancelar
            </Button>
            <Button
              loading={pending}
              disabled={!picked}
              onClick={() =>
                void run('POST', '/whatsapp/meta/concluir', {
                  phone_number_id: picked,
                  system_user_id: user || null,
                })
              }
            >
              Conectar este número
            </Button>
          </div>
        )
      }
    >
      <Fields>
        <Note>A Meta autorizou o acesso. Nada muda até você conectar.</Note>
        <RadioGroup
          variant="cards"
          ariaLabel="Número que envia as mensagens"
          value={picked}
          onChange={setPicked}
          options={numbers.map((n) => ({
            value: n.id,
            label: [n.number, n.name].filter(Boolean).join(' · ') || n.id,
            description: `Conta: ${n.account} · Portfólio: ${n.business.name}${n.id === c.phone_number_id ? ' · em uso' : ''}`,
          }))}
        />
        {business && (
          <Field
            label="Usuário do sistema"
            hint="É dele o token permanente, gerado no portfólio com o controle desta conta do WhatsApp."
          >
            <Select
              value={user}
              onChange={(event) => setOwner({ business: business.id, user: event.target.value })}
              options={[
                { value: '', label: 'ODSign (criado se ainda não existir)' },
                ...business.system_users
                  .filter((u) => u.name !== 'ODSign')
                  .map((u) => ({ value: u.id, label: u.name })),
              ]}
            />
          </Field>
        )}
        <Banner tone="warning">
          As mensagens de todas as contas passam a sair por este número na Cloud API, e o webhook é
          configurado junto.
        </Banner>
      </Fields>
    </Card>
  );
}

/** Conexão pela tela da Meta: a entrada (ou a escolha do número, na volta) e o aplicativo. */
function MetaApp({
  connection: c,
  form,
  error,
}: {
  connection: WaConnectionData;
  form: CredentialsForm;
  error: string | null;
}) {
  const { canWrite } = useOds();
  const ask = useOdsConfirm();
  const save = async () => {
    if (
      c.active &&
      form.removing &&
      !(await ask({
        title: 'Remover o segredo do app?',
        body: [
          'Os avisos de entrega e de leitura deixam de ser aceitos até outro segredo ser salvo.',
          'O valor não volta. Para desfazer, é preciso colar o segredo de novo.',
        ],
        confirm: 'Remover e salvar',
        danger: true,
      }))
    )
      return;
    await form.save();
  };
  return (
    <>
      {error && (
        <Banner tone="danger" title="A Meta não concluiu a conexão">
          {error}
        </Banner>
      )}
      {c.meta.choices ? (
        <MetaNumber connection={c} choices={c.meta.choices} />
      ) : (
        <MetaEntry meta={c.meta} dirty={form.dirty} />
      )}
      <Card
        title="Aplicativo da Meta"
        footer={
          canWrite && (
            <SaveBar
              dirty={form.dirty}
              loading={form.pending}
              label="Salvar o aplicativo"
              onSave={() => void save()}
              onReset={form.reset}
            />
          )
        }
      >
        <Fields>
          <Note>
            Uma vez só: o aplicativo ODSign, do portfólio Orvya Digital, com o Login do Facebook para
            Empresas.
          </Note>
          <div className="grid gap-4 sm:grid-cols-2">
            <CredentialField
              form={form}
              name="app_id"
              label="ID do app (Meta for Developers)"
              numeric
              hint={c.snapshot.token?.app_name ? `Em uso: ${c.snapshot.token.app_name}.` : undefined}
            />
            <SecretField label="Segredo do app" {...form.secret('app_secret')} />
          </div>
          <CredentialField
            form={form}
            name="login_config_id"
            label="ID da configuração do login"
            numeric
            hint="Login do Facebook para Empresas › Configurações: token de acesso do usuário, com business_management, whatsapp_business_management e whatsapp_business_messaging."
          />
          <CopyField
            label="URI de redirecionamento do OAuth"
            hint="Cadastre no aplicativo da Meta."
            value={c.meta.redirect_uri}
          />
          {c.active && form.dirty && (
            <Banner tone="warning">
              Trocar o aplicativo ou o segredo vale na hora: os envios param se o token em uso for de outro
              aplicativo, até você conectar.
            </Banner>
          )}
        </Fields>
      </Card>
    </>
  );
}

function Webhook({ connection: c, dirty }: { connection: WaConnectionData; dirty: boolean }) {
  const { url, verify_token: token, last_event_at: last, fields } = c.webhook;
  // Endereço de outro sistema posto no número: a situação dos envios não chega ao ODSign.
  const current = c.snapshot.numbers?.find((n) => n.id === c.phone_number_id)?.webhook_configuration
    ?.phone_number;
  const elsewhere = current && current !== url ? current : null;
  return (
    <Card
      title="Webhook"
      footer={
        <RunButton
          path="/whatsapp/webhook"
          reason={
            c.configured && !dirty
              ? null
              : 'Salve as credenciais e teste a conexão antes de configurar o webhook.'
          }
        >
          {c.app_ready ? 'Configurar automaticamente' : 'Inscrever o app na conta'}
        </RunButton>
      }
    >
      <div className="flex flex-col gap-4">
        <HealthLine
          tone={last ? 'success' : 'warning'}
          label={last ? `Último evento ${relative(last)}` : 'Nenhum evento recebido ainda'}
          detail={last ? dateTime(last) : undefined}
        />
        {c.snapshot.subscribed === false && (
          <Note tone="warning">O app não está inscrito na conta WhatsApp Business.</Note>
        )}
        {elsewhere && (
          <Note tone="warning">
            Os eventos deste número vão para {elsewhere}, e não para o ODSign. Configure de novo para
            trazê-los de volta.
          </Note>
        )}
        <CopyField label="URL de retorno (callback)" value={url} />
        <CopyField label="Token de verificação" value={token} shown="••••••••••••" />
        {fields.length > 0 && (
          <Disclosure title={`Ver os ${fields.length} eventos do webhook`}>
            <Note>{fields.join(', ')}.</Note>
          </Disclosure>
        )}
        {!c.app_ready && (
          <Note>
            Com o ID e o segredo do app nas credenciais, o endereço e os eventos também são configurados na
            Meta por aqui.
          </Note>
        )}
      </div>
    </Card>
  );
}
