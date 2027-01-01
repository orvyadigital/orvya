import type { OdsPage } from '../client';
import type { OdsTone } from '../ui';

// Formatos das páginas WhatsApp e SMS do Superadmin do ODSign (WhatsAppController, WhatsAppMarketingController,
// WhatsAppQrController e SmsController de lá).

/** Valores guardados de uma integração: os segredos chegam mascarados e nunca são mostrados aqui. */
export type Credentials = Record<string, string | number | boolean | null>;

export interface FailedSend {
  id: number;
  at: string | null;
  action_label: string;
  template?: string | null;
  to: string;
  account: { id: number; name: string } | null;
  code: string | null;
  error: string | null;
  provider?: string | null;
}
export interface FailureFilters {
  failure: 'failed' | 'skipped';
  period: string;
}

export interface WaPreviewData {
  header: string | null;
  /** Endereço da imagem do cabeçalho no ODSign. */
  image?: string | null;
  body: string;
  footer: string | null;
  buttons: { type: string; text: string }[];
}
export interface WaParameter {
  key: string;
  component: 'header' | 'body' | 'button';
  name: string;
  label: string;
  kind?: 'url' | 'copy_code' | 'quick_reply' | 'document' | 'image';
}
export type WaCategory = 'UTILITY' | 'MARKETING' | 'AUTHENTICATION';
export interface WaTemplateForm {
  name: string;
  language: string;
  category: WaCategory;
  header: string;
  body: string;
  footer: string;
  button_text: string;
  /** Marketing: o endereço fixo do botão. */
  button_url?: string;
  /** Marketing: o modelo de onde vem a imagem do topo. */
  image_from?: number | null;
  security_recommendation?: boolean;
  code_expiration_minutes?: number;
}
export interface WaTemplate {
  id: number;
  meta_id: string | null;
  name: string;
  language: string;
  language_label: string;
  category: string;
  category_label: string;
  status: string;
  status_label: string;
  quality: string | null;
  quality_label: string | null;
  rejected_reason: string | null;
  status_detail: string | null;
  preview: WaPreviewData;
  parameters: WaParameter[];
  form: WaTemplateForm | null;
  used_by: string[];
  updated_at: string | null;
}
export interface WaAction {
  key: string;
  group: string;
  group_label: string;
  label: string;
  description: string;
  category: WaCategory;
  variables: string[];
  quota: boolean;
  /** Ação usada quando esta não tem modelo pronto. */
  fallback: string | null;
  template_id: number | null;
  active: boolean;
  mapping: Record<string, string>;
  required: boolean | null;
  /** Só na assinatura pelo WhatsApp; null nas demais ações. */
  flow_id: string | null;
  flow_document_id: string | null;
  document: boolean;
  ready: boolean;
  issues: string[];
  warnings: string[];
  suggested: number | null;
  sent_month: number;
  /** Texto comum (QR Code e conversa aberta); null: a ação só sai pelo modelo. */
  text_preview: string | null;
  text_template: string | null;
  text_default: string | null;
  text_variables: { key: string; label: string }[];
  text_required: string[];
  text_examples: Record<string, string>;
  compatible: { id: number; auto: Record<string, string> }[];
}
export interface WaVariable {
  key: string;
  label: string;
  example: string;
  button?: boolean;
}
interface WaHealth {
  can_send_message?: string;
  entities?: { entity_type?: string; additional_info?: string[] }[];
}
export interface WaNumber {
  id: string;
  display_phone_number?: string;
  verified_name?: string;
  quality_rating?: string;
  status?: string;
  platform_type?: string;
  account_mode?: string;
  throughput?: { level?: string };
  whatsapp_business_manager_messaging_limit?: string;
  messaging_limit_tier?: string;
  is_official_business_account?: boolean;
  health_status?: WaHealth;
  webhook_configuration?: { phone_number?: string };
}
export interface WaMetaBusiness {
  id: string;
  name: string;
  numbers: { id: string; number: string; name: string; account: string }[];
  system_users: { id: string; name: string }[];
}
export interface WaConnectionData {
  configured: boolean;
  active: boolean;
  /** Vale a configuração do servidor do ODSign, não a do painel. */
  env: boolean;
  credentials: Credentials;
  env_available: boolean;
  last_test_ok: boolean | null;
  last_error: string | null;
  tested_at: string | null;
  phone_number_id: string | null;
  app_ready: boolean;
  meta: {
    ready: boolean;
    in_use: boolean;
    redirect_uri: string;
    /** Na volta da Meta: os portfólios autorizados, com os números e os usuários do sistema de cada um. */
    choices: WaMetaBusiness[] | null;
    /** O que impediu a volta da Meta; vem uma vez só. */
    error: string | null;
  };
  api_version: string;
  snapshot: {
    fetched_at: string | null;
    error: string | null;
    stale?: boolean;
    waba: {
      id?: string;
      name?: string;
      business_verification_status?: string;
      account_review_status?: string;
      whatsapp_business_manager_messaging_limit?: string;
      currency?: string;
      health_status?: WaHealth;
    } | null;
    numbers: WaNumber[] | null;
    subscribed: boolean | null;
    token?: {
      valid: boolean;
      expires_at?: number | null;
      app_name?: string | null;
      error?: string;
    } | null;
    events?: Record<string, { at: string; value: Record<string, unknown> }>;
  };
  webhook: { url: string; verify_token: string | null; last_event_at: string | null; fields: string[] };
}
export interface WaQrData {
  active: boolean;
  configured: boolean;
  /** Leu o QR Code e não foi desconectado. */
  paired: boolean;
  status: string;
  status_label: string;
  number: string | null;
  name: string | null;
  checked_at: string | null;
  paused_until: string | null;
  pause_reason: string | null;
  capping: { cappingStatus?: string; totalQuota?: number; usedQuota?: number } | null;
  error: string | null;
  limit_reached: string | null;
  settings: {
    api_url: string;
    api_key: string | null;
    session: string;
    webhook_url: string | null;
    hourly_limit: number;
    daily_limit: number;
    min_interval: number;
  };
  default_webhook_url: string;
}
export type WaMethod = 'cloud' | 'qr';

export interface WaOption {
  value: string;
  label: string;
}
export interface WaMarketingTemplate {
  id: number;
  name: string;
  status: string;
  status_label: string;
  preview: WaPreviewData;
  /** Por que o modelo não serve para marketing (null: serve). */
  issue: string | null;
  recreate: WaTemplateForm | null;
}
export interface WaCampaign {
  id: number;
  name: string;
  kind: 'campaign' | 'automation' | 'single';
  kind_label: string;
  status: 'draft' | 'scheduled' | 'sending' | 'active' | 'paused' | 'sent' | 'canceled';
  status_label: string;
  status_detail: string | null;
  template_id: number | null;
  template: string | null;
  segment: string;
  plan_id: number | null;
  admins: boolean;
  trigger: string | null;
  trigger_label: string | null;
  delay_days: number;
  scheduled_at: string | null;
  /** Data e hora marcadas, no horário de Brasília. */
  date: string | null;
  hour: number | null;
  at: string | null;
  editable: boolean;
  results: {
    waiting: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    skipped: number;
  } | null;
}
export interface WaMarketingPerson {
  kind: 'user' | 'signer';
  id: number;
  name: string;
  phone: string;
  source: string | null;
  at: string | null;
}
export interface WaMarketingData {
  enabled: boolean;
  obstacle: string | null;
  invites: boolean;
  daily_limit: number;
  min_days: number;
  sent_today: number;
  hours: [number, number];
  kpis: {
    accepted: number;
    signers: number;
    waiting: number;
    people: number;
    left: number;
    sent: number;
    delivered: number;
    read: number;
  };
  segments: WaOption[];
  triggers: WaOption[];
  plans: { value: number; label: string }[];
  templates: WaMarketingTemplate[];
  campaigns: OdsPage<WaCampaign>;
  people: OdsPage<WaMarketingPerson>;
}
export interface WaRecommended {
  name: string;
  label: string;
  category: string;
  exists: boolean;
}
export interface WaPageProps {
  method: WaMethod;
  qr: WaQrData;
  sessionText: { enabled: boolean; open: number };
  connection: WaConnectionData;
  templates: WaTemplate[];
  actions: WaAction[];
  kpis: {
    month_total: number;
    delivered: number;
    read: number;
    failed: number;
    skipped: number;
    approved: number;
    pending: number;
    templates: number;
  };
  variables: WaVariable[];
  languages: WaOption[];
  recommended: WaRecommended[];
  linkBase: string;
  failures: OdsPage<FailedSend>;
  failureFilters: FailureFilters;
  marketing: WaMarketingData;
  appName: string;
}

export const WA_TABS = ['overview', 'actions', 'templates', 'marketing', 'falhas', 'conexao'] as const;
export type WaTab = (typeof WA_TABS)[number];

export const TEMPLATE_TONE: Record<string, OdsTone> = {
  APPROVED: 'success',
  PENDING: 'warning',
  IN_APPEAL: 'info',
  REJECTED: 'danger',
  PAUSED: 'warning',
  DISABLED: 'danger',
  LIMIT_EXCEEDED: 'danger',
  LOCKED: 'danger',
};
export const QUALITY: Record<string, { label: string; tone: OdsTone }> = {
  GREEN: { label: 'Alta', tone: 'success' },
  YELLOW: { label: 'Média', tone: 'warning' },
  RED: { label: 'Baixa', tone: 'danger' },
  UNKNOWN: { label: 'Sem avaliação', tone: 'neutral' },
  NA: { label: 'Sem avaliação', tone: 'neutral' },
};
export const NUMBER_STATUS: Record<string, { label: string; tone: OdsTone }> = {
  CONNECTED: { label: 'Conectado', tone: 'success' },
  PENDING: { label: 'Pendente', tone: 'warning' },
  DISCONNECTED: { label: 'Desconectado', tone: 'danger' },
  FLAGGED: { label: 'Sinalizado', tone: 'warning' },
  RESTRICTED: { label: 'Restrito', tone: 'danger' },
  RATE_LIMITED: { label: 'Limitado', tone: 'warning' },
  BANNED: { label: 'Banido', tone: 'danger' },
  MIGRATED: { label: 'Migrado', tone: 'neutral' },
  DELETED: { label: 'Excluído', tone: 'neutral' },
};
const TIERS: Record<string, string> = {
  TIER_50: '50',
  TIER_250: '250',
  TIER_1K: '1.000',
  TIER_2K: '2.000',
  TIER_10K: '10.000',
  TIER_100K: '100.000',
  TIER_UNLIMITED: 'Ilimitado',
  TIER_NOT_SET: 'Não definido',
};
/** Limite de envio da Meta: "250 pessoas por dia". */
export function tierLabel(tier: string | null | undefined): string {
  if (!tier) return '—';
  const v = TIERS[tier] ?? tier;
  return /^\d/.test(v) ? `${v} pessoas por dia` : v;
}

/** Todos os modelos de marketing na escolha; o que não dá para enviar aparece desligado, com a situação. */
export const marketingOptions = (templates: WaMarketingTemplate[]) =>
  templates.map((t) => ({
    value: String(t.id),
    label: t.issue
      ? `${t.name} (${t.status === 'APPROVED' ? 'não serve' : t.status_label.toLowerCase()})`
      : t.name,
    disabled: !!t.issue,
  }));
/** O botão que o ODSign põe em todo modelo de marketing. */
export const OPT_OUT_BUTTON = 'Não quero receber';

export interface SmsMeasure {
  chars: number;
  segments: number;
  unicode: boolean;
  per_segment: number;
}
export interface SmsProvider {
  key: string;
  label: string;
  position: number;
  /** Tipo da integração, nas rotas de Integrações. */
  integration: string;
  enabled: boolean;
  configured: boolean;
  has_key: boolean;
  source: 'panel' | 'env' | null;
  env_available: boolean;
  active: boolean;
  credentials: Credentials;
  last_test_ok: boolean | null;
  last_error: string | null;
  tested_at: string | null;
  paused: { until: string; reason: string; status: number | null } | null;
  snapshot: {
    fetched_at: string | null;
    error: string | null;
    balance: number | null;
    price?: number | null;
    /** Quantos SMS o saldo cobre. */
    sms?: number | null;
  };
  max_chars: number | null;
  month: number;
  webhook: { url: string | null; last_event_at: string | null };
  sandbox?: boolean;
}
export interface SmsAction {
  key: string;
  group: string;
  group_label: string;
  label: string;
  description: string;
  variables: string[];
  required: string[];
  quota: boolean;
  fallback: string | null;
  active: boolean;
  /** Só na confirmação do celular: exigir antes de liberar o app. */
  required_option: boolean;
  body: string | null;
  default: string;
  text: string;
  /** Código da conta: "Remover acentos" não vale. */
  keeps_accents: boolean;
  max_chars: number | null;
  minutes: string;
  preview: string;
  measure: SmsMeasure;
  length_note: string | null;
  ready: boolean;
  issues: string[];
  sent_month: number;
}
export interface SmsMessage {
  id: number;
  created_at: string;
  action_label: string;
  to: string;
  who: string | null;
  account: { id: number; name: string } | null;
  body: string | null;
  segments: number;
  provider_label: string | null;
  /** Saiu pela reserva. */
  fallback: boolean;
  attempts: { provider: string; at: string | null; outcome: string | null; detail: string | null }[];
  can_check: boolean;
  status: string;
  status_label: string;
  status_detail: string | null;
  error: string | null;
  counts_quota: boolean;
  reply: string | null;
  replied_at: string | null;
  sent_at: string | null;
  delivered_at: string | null;
}
export interface SmsPageProps {
  providers: SmsProvider[];
  stripAccents: boolean;
  actions: SmsAction[];
  messages: OdsPage<SmsMessage>;
  failures: OdsPage<FailedSend>;
  failureFilters: FailureFilters;
  kpis: {
    month_total: number;
    month_parts: number;
    delivered: number;
    failed: number;
    skipped: number;
    uncertain: number;
    fallback: number;
    replies: number;
  };
  variables: { key: string; label: string; example: string }[];
  examples: Record<string, string>;
  appName: string;
}
export const SMS_TABS = ['overview', 'actions', 'messages', 'falhas', 'conexao'] as const;
export type SmsTab = (typeof SMS_TABS)[number];

export const SMS_TONE: Record<string, OdsTone> = {
  uncertain: 'warning',
  accepted: 'info',
  sent: 'info',
  delivered: 'success',
  read: 'success',
  failed: 'danger',
  skipped: 'warning',
};

/** Situação resumida de um provedor de SMS. */
export function providerState(p: SmsProvider): {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'neutral';
  detail: string;
} {
  if (!p.has_key)
    return { label: 'Não conectado', tone: 'neutral', detail: 'Informe as credenciais para usar.' };
  if (!p.enabled) return { label: 'Desligado', tone: 'neutral', detail: 'Fora da ordem de envio.' };
  if (!p.configured)
    return { label: 'Incompleto', tone: 'warning', detail: 'Complete a configuração na aba Conexão.' };
  if (p.paused) return { label: 'Em pausa', tone: 'warning', detail: p.paused.reason };
  if (p.last_test_ok === false || p.snapshot.error)
    return {
      label: 'Com erro',
      tone: 'danger',
      detail: p.snapshot.error || p.last_error || 'Falha no último teste.',
    };
  return { label: 'Pronto', tone: 'success', detail: p.position === 1 ? 'Principal' : 'Reserva' };
}

/** Itens na ordem em que chegaram, juntos pelo grupo. */
export function byGroup<T extends { group: string; group_label: string }>(items: T[]) {
  const out = new Map<string, { key: string; label: string; items: T[] }>();
  for (const item of items) {
    const group = out.get(item.group) ?? { key: item.group, label: item.group_label, items: [] };
    group.items.push(item);
    out.set(item.group, group);
  }
  return [...out.values()];
}

/** Saldo como o provedor informa. */
export const providerBalance = (p: SmsProvider) =>
  p.snapshot.balance === null || p.snapshot.balance === undefined
    ? '—'
    : p.snapshot.balance.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
