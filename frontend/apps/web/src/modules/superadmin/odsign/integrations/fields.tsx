import { Button, Field, PasswordInput, Select, Textarea, TextInput } from '@orvya/ui';
import type { Credential, IntegrationsProps } from './types';

type Values = Record<string, Credential>;
export interface CredentialField {
  key: string;
  label: string;
  hint?: string;
  placeholder?: string;
  /** Nunca volta para a tela: em branco, o guardado continua. */
  secret?: boolean;
  options?: { value: string; label: string }[];
  type?: 'number' | 'email';
  min?: number;
  max?: number;
  rows?: number;
  half?: boolean;
  when?: (values: Values) => boolean;
}

/** Marcos que podem ir ao Google Ads, com o nome sugerido da conversão. */
export const AD_EVENTS = [
  { key: 'cadastro', label: 'Cadastro', placeholder: 'ODSign - Cadastro' },
  { key: 'ativacao', label: '1º envio a outra pessoa', placeholder: 'ODSign - Ativacao' },
  { key: 'teste_iniciado', label: 'Teste grátis iniciado', placeholder: 'ODSign - Teste' },
  { key: 'checkout_iniciado', label: 'Contratação iniciada', placeholder: 'ODSign - Checkout' },
  { key: 'pagamento_1', label: '1º pagamento (com o valor)', placeholder: 'ODSign - Pagamento' },
  { key: 'renovacao', label: 'Renovação (com o valor)', placeholder: 'ODSign - Renovacao' },
];

const MICROSOFT_ID = '00000000-0000-0000-0000-000000000000';
const MICROSOFT_SECRET =
  'Certificados e segredos › Novo segredo do cliente: copie o Valor, e não o ID do segredo. Ele vence em até 24 meses: crie outro antes e troque aqui.';
const driver = (v: Values) => String(v.driver || 'smtp');
const viaSmtp = (v: Values) => driver(v) !== 'ses';
const viaSes = (v: Values) => driver(v) === 'ses';

function specOf(type: string, p: IntegrationsProps): CredentialField[] {
  switch (type) {
    case 'asaas':
      return [
        { key: 'api_key', label: 'Chave da API', secret: true },
        {
          key: 'environment',
          label: 'Ambiente',
          half: true,
          placeholder: 'Selecione',
          options: [
            { value: 'sandbox', label: 'Testes (Sandbox)' },
            { value: 'production', label: 'Produção' },
          ],
        },
        {
          key: 'overdue_days',
          label: 'Parar os envios após (dias vencidos)',
          hint: 'Com 0, os envios não param.',
          type: 'number',
          min: 0,
          max: 120,
          half: true,
        },
        {
          key: 'webhook_token',
          label: 'Token do webhook',
          hint: 'Configure o mesmo token no painel do Asaas.',
          secret: true,
        },
      ];
    case 's3':
      return [
        { key: 'key', label: 'Chave de acesso (access key)', secret: true, half: true },
        { key: 'secret', label: 'Segredo (secret)', secret: true, half: true },
        { key: 'region', label: 'Região', placeholder: 'us-east-1', half: true },
        { key: 'bucket', label: 'Bucket', half: true },
        {
          key: 'endpoint',
          label: 'Endereço do serviço (opcional)',
          placeholder: 'Para MinIO, R2, Wasabi etc.',
        },
      ];
    case 'mail':
      return [
        {
          key: 'driver',
          label: 'Envio por',
          placeholder: 'Selecione',
          options: [
            { value: 'hostinger', label: 'Hostinger (Mail API)' },
            { value: 'smtp', label: 'SMTP' },
            { value: 'ses', label: 'Amazon SES' },
          ],
        },
        {
          key: 'api_token',
          label: 'Token da Mail API',
          hint: `No hPanel, em E-mails › Agentic mail › API, gere o token da caixa que envia.${p.mailAddress ? ` Os e-mails saem por ${p.mailAddress}.` : ''} O SMTP abaixo, quando preenchido, fica de reserva.`,
          secret: true,
          when: (v) => driver(v) === 'hostinger',
        },
        { key: 'host', label: 'Servidor', half: true, when: viaSmtp },
        { key: 'port', label: 'Porta', placeholder: '587', half: true, when: viaSmtp },
        { key: 'username', label: 'Usuário', half: true, when: viaSmtp },
        { key: 'password', label: 'Senha', secret: true, half: true, when: viaSmtp },
        {
          key: 'encryption',
          label: 'Segurança',
          placeholder: 'Selecione',
          half: true,
          when: viaSmtp,
          options: [
            { value: 'tls', label: 'TLS' },
            { value: 'ssl', label: 'SSL' },
            { value: 'none', label: 'Nenhuma' },
          ],
        },
        { key: 'key', label: 'Chave de acesso (key)', secret: true, half: true, when: viaSes },
        { key: 'secret', label: 'Segredo (secret)', secret: true, half: true, when: viaSes },
        { key: 'region', label: 'Região', placeholder: 'us-east-1', half: true, when: viaSes },
        {
          key: 'from_address',
          label: 'Remetente (e-mail)',
          type: 'email',
          half: true,
          hint: 'O remetente de Configurações gerais › E-mails, quando preenchido, vale no lugar deste.',
        },
        { key: 'from_name', label: 'Remetente (nome)', half: true },
      ];
    case 'github':
      return [
        {
          key: 'token',
          label: 'Token de acesso',
          placeholder: 'github_pat_...',
          hint: 'Token fine-grained com a permissão Contents: Read-only no repositório. Só é enviado ao github.com.',
          secret: true,
        },
      ];
    case 'anthropic':
      return [
        {
          key: 'api_key',
          label: 'Chave da API',
          placeholder: 'sk-ant-...',
          hint: 'Console da Anthropic › API keys.',
          secret: true,
          half: true,
        },
        {
          key: 'model',
          label: 'Modelo',
          placeholder: p.ai.default_model,
          hint: `Vazio: ${p.ai.default_model} (Haiku). Use o Sonnet (claude-sonnet-5-5) só se o Haiku errar com documentos reais.`,
          half: true,
        },
      ];
    case 'atende':
      return [
        { key: 'url', label: 'Endereço do serviço', placeholder: 'https://atende.exemplo.com.br' },
        {
          key: 'key_id',
          label: 'Código da chave',
          hint: 'Painel do Atende › Configurações › Ligação com o app › Criar chave nova.',
          half: true,
        },
        {
          key: 'secret',
          label: 'Segredo da chave',
          hint: 'Aparece uma vez só, ao criar a chave.',
          secret: true,
          half: true,
        },
      ];
    case 'google_drive':
      return [
        {
          key: 'api_key',
          label: 'Chave da API',
          placeholder: 'AIza...',
          hint: 'Google Cloud › APIs e serviços › Credenciais, no mesmo projeto do cliente OAuth da integração Login com Google. Ela vai ao navegador de quem usa: restrinja-a aos endereços e às APIs indicados abaixo.',
          secret: true,
        },
      ];
    case 'onedrive':
    case 'microsoft':
      return [
        {
          key: 'client_id',
          label: 'ID do aplicativo (cliente)',
          placeholder: MICROSOFT_ID,
          hint: `Microsoft Entra › Registros de aplicativo › o aplicativo do ODSign › Visão geral.${type === 'microsoft' ? ' Pode ser o mesmo do OneDrive.' : ''}`,
        },
        { key: 'client_secret', label: 'Segredo do cliente', hint: MICROSOFT_SECRET, secret: true },
      ];
    case 'dropbox':
      return [
        {
          key: 'client_id',
          label: 'App key',
          hint: 'Dropbox App Console › o aplicativo do ODSign › Settings.',
        },
        { key: 'client_secret', label: 'App secret', hint: 'Na mesma página, em Show.', secret: true },
      ];
    case 'web_risk':
      return [
        {
          key: 'api_key',
          label: 'Chave da API',
          placeholder: 'AIza...',
          hint: 'Google Cloud › APIs e serviços › Credenciais, com a Web Risk API ativada e o faturamento ligado. Restrinja a chave a essa API.',
          secret: true,
        },
      ];
    case 'google_ads':
      return AD_EVENTS.map((e) => ({
        key: `name_${e.key}`,
        label: e.label,
        placeholder: e.placeholder,
        hint: 'Nome da conversão, igual ao criado no Google Ads.',
        half: true,
      }));
    case 'icp_seal':
      return [
        {
          key: 'operator_cnpj',
          label: 'CNPJ da operadora',
          placeholder: '00.000.000/0000-00',
          hint: 'O certificado de selo precisa ser deste CNPJ.',
          half: true,
        },
      ];
    case 'google':
      return [
        {
          key: 'client_id',
          label: 'Client ID',
          placeholder: '000000000000-abc.apps.googleusercontent.com',
        },
        { key: 'client_secret', label: 'Client secret', placeholder: 'GOCSPX-...', secret: true },
        {
          key: 'ios_client_id',
          label: 'Client ID do app do iPhone (cliente do tipo iOS, opcional)',
          placeholder: '000000000000-ios.apps.googleusercontent.com',
        },
      ];
    case 'apple':
      return [
        {
          key: 'team_id',
          label: 'Team ID',
          placeholder: p.apple.team_id ?? 'ABCDE12345',
          hint: p.apple.team_id ? 'Vazio, vale o que está no servidor.' : undefined,
          half: true,
        },
        { key: 'key_id', label: 'Key ID', placeholder: 'ABCDE12345', half: true },
        {
          key: 'private_key',
          label: 'Chave (.p8)',
          placeholder: '-----BEGIN PRIVATE KEY-----',
          rows: 4,
          secret: true,
        },
        {
          key: 'services_id',
          label: 'Services ID (site)',
          placeholder: 'br.com.exemplo.web',
          hint: 'Vazio: o botão não aparece no site, só no app do iPhone.',
        },
      ];
    case 'webhooks':
      return [
        {
          key: 'timeout',
          label: 'Tempo limite (segundos)',
          hint: 'De 1 a 60 segundos.',
          type: 'number',
          min: 1,
          max: 60,
          half: true,
        },
      ];
    default:
      return [];
  }
}

/** Com controle próprio na tela da integração. */
const APART = ['feed_password', 'icp_brand'];
const SECRET_KEYS =
  /^(api_key|api_token|webhook_token|webhook_secret|secret|password|key|token|oauth_token|app_secret|client_secret|private_key)$/;
const LABELS: Record<string, string> = {
  client_id: 'ID do aplicativo (cliente)',
  client_secret: 'Segredo do cliente',
  api_key: 'Chave da API',
  token: 'Token de acesso',
  url: 'Endereço',
};
const generic = (key: string): CredentialField => ({
  key,
  label: LABELS[key] ?? key.replace(/_+/g, ' ').replace(/^./, (c) => c.toUpperCase()),
  secret: SECRET_KEYS.test(key),
});
/** Os campos da integração e, no fim, os que o ODSign acrescentou e o console ainda não conhece. */
export function credentialFields(type: string, p: IntegrationsProps): CredentialField[] {
  const spec = specOf(type, p);
  const known = [...APART, ...spec.map((f) => f.key)];
  const added = Object.keys(p.integrations[type]?.credentials ?? {}).filter((key) => !known.includes(key));
  return [...spec, ...added.map(generic)];
}

export function CredentialInputs({
  fields,
  saved,
  values,
  changed,
  errors,
  disabled,
  onChange,
  onKeep,
}: {
  fields: CredentialField[];
  saved: Values;
  values: Values;
  changed: Partial<Values>;
  errors: Record<string, string>;
  disabled: boolean;
  onChange: (key: string, value: string | null) => void;
  /** Desfaz a troca de um segredo: o guardado continua. */
  onKeep: (key: string) => void;
}) {
  const visible = fields.filter((f) => f.when?.(values) ?? true);
  if (!visible.length) return null;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {visible.map((f) => {
        const stored = f.secret && !!saved[f.key];
        const erasing = stored && f.key in changed && !changed[f.key];
        const common = {
          disabled,
          placeholder: erasing
            ? 'Será apagado ao salvar'
            : stored
              ? `Guardado (${String(saved[f.key])})`
              : f.placeholder,
          autoComplete: 'off',
        };
        const secret = {
          ...common,
          spellCheck: false,
          value: String(changed[f.key] ?? ''),
          onChange: (e: { target: { value: string } }) =>
            e.target.value ? onChange(f.key, e.target.value) : onKeep(f.key),
        };
        const plain = {
          ...common,
          value: String(values[f.key] ?? ''),
          onChange: (e: { target: { value: string } }) => onChange(f.key, e.target.value || null),
        };
        return (
          <Field
            key={f.key}
            label={f.label}
            hint={
              [f.hint, stored && 'Em branco, o guardado continua.'].filter(Boolean).join(' ') || undefined
            }
            error={errors[`credentials.${f.key}`]}
            className={f.half ? undefined : 'sm:col-span-2'}
            labelExtra={
              stored && !disabled ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => (erasing ? onKeep(f.key) : onChange(f.key, null))}
                >
                  {erasing ? 'Manter o guardado' : 'Apagar'}
                </Button>
              ) : undefined
            }
          >
            {f.options ? (
              <Select
                disabled={disabled}
                value={plain.value}
                options={f.options}
                placeholder={f.placeholder}
                onChange={plain.onChange}
              />
            ) : f.rows ? (
              <Textarea rows={f.rows} {...(f.secret ? secret : plain)} />
            ) : f.secret ? (
              <PasswordInput {...secret} />
            ) : (
              <TextInput type={f.type ?? 'text'} min={f.min} max={f.max} {...plain} />
            )}
          </Field>
        );
      })}
    </div>
  );
}
