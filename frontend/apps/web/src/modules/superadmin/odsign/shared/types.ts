import type { OdsTone } from '../ui';

// Formatos que o Superadmin do ODSign entrega (`Components/Superadmin/types.ts` de lá).

/** Painel: os indicadores e o que pede atenção, só das áreas da pessoa. */
export interface OdsKpi {
  key: string;
  label: string;
  value: number;
  detail: string | null;
  href: string | null;
  money?: boolean;
}
export interface OdsAttention {
  key: string;
  label: string;
  count: number;
  detail: string | null;
  href: string;
  tone: 'danger' | 'warning';
}
export interface OdsHomeProps {
  kpis: OdsKpi[];
  attention: OdsAttention[];
}
export interface OdsOption {
  id: number;
  name: string;
  /** Pague pelo uso: só o próprio cliente ativa. */
  usage_based?: boolean;
}
export interface OdsSituation {
  label: string;
  tone: OdsTone;
  reason: string | null;
}
export interface OdsCan {
  accounts: boolean;
  users: boolean;
  team: boolean;
  billing: boolean;
  plans: boolean;
  support: boolean;
  links: boolean;
}
export interface OdsCustomerKpis {
  accounts_active: number;
  accounts_suspended: number;
  accounts_new: number;
  users: number;
  users_active_7d: number;
  users_blocked: number;
  envelopes_month: number;
}
export interface OdsAccountRow {
  id: number;
  name: string;
  document: string | null;
  email: string | null;
  status: string;
  plan: string | null;
  plan_id: number | null;
  users_count: number;
  envelopes_month: number;
  last_activity_at: string | null;
  custom_limits: Record<string, number | null>;
  created_at: string;
  situation: OdsSituation;
}
export interface OdsUserRow {
  id: number;
  name: string;
  email: string;
  phone?: string | null;
  phone_verified?: boolean;
  avatar_url: string | null;
  role: string;
  status: string;
  is_superadmin: boolean;
  account_id: number | null;
  account?: string | null;
  account_suspended?: boolean;
  /** Por que não dá para acessar como a pessoa agora (null: dá). */
  impersonate_refusal?: string | null;
  last_login_at: string | null;
  created_at?: string | null;
}
export interface OdsActivity {
  id: number;
  user: string;
  avatar_url: string | null;
  action: string;
  /** "{quem} {action_label} {target_label} {description}"; sem alvo (null), nem a descrição aparece. */
  action_label: string;
  target_type: string | null;
  target_label: string | null;
  description: string | null;
  changes: Record<string, unknown> | null;
  ip: string | null;
  impersonated: boolean;
  created_at: string;
}
export interface OdsFeatureRow {
  key: string;
  name: string;
  override: boolean | null;
  effective: boolean;
  level: 'user' | 'account' | 'plan' | 'global' | 'requires' | 'unknown';
  base: boolean;
  requires: string | null;
}
export interface OdsPlanOption {
  id: number;
  name: string;
  price: string | number;
  discount_pct: number;
  cycle: string;
}
export interface OdsPayment {
  id: number;
  account: string | null;
  account_id: number;
  value: number;
  due_date: string | null;
  status: string;
  status_label: string;
  billing_type: string | null;
  description: string | null;
  invoice_url: string | null;
  asaas: boolean;
  unconfirmed?: boolean;
  debiting?: boolean;
  order_plan?: string | null;
  suspended_by_billing?: boolean;
}
export interface OdsImpersonateTarget {
  id: number;
  name: string;
  email?: string | null;
  refusal?: string | null;
}
