// Formatos das páginas de Planos do ODSign (PlanController, UsagePriceController, CouponController e PartnerController de lá).

export const PLAN_LIMITS = [
  { key: 'max_users', label: 'Usuários' },
  { key: 'max_envelopes_month', label: 'Envelopes por mês' },
  { key: 'max_whatsapp_month', label: 'WhatsApp por mês', hint: '0 = não incluído.' },
  { key: 'max_sms_month', label: 'SMS por mês', hint: '0 = não incluído (a forma de envio SMS some).' },
  {
    key: 'max_short_links_month',
    label: 'Links curtos por mês',
    hint: '0 = não incluído. Excluir um link não devolve o do mês.',
  },
  {
    key: 'max_custom_links',
    label: 'Finais personalizados',
    hint: 'Quantos a conta tem ao mesmo tempo, além dos do mês. 0 = não incluído.',
  },
] as const;
export type LimitKey = (typeof PLAN_LIMITS)[number]['key'];

export interface OdsPlan extends Record<LimitKey, number | null> {
  id: number;
  name: string;
  price: string;
  monthly: number;
  /** Preço já com o desconto do plano. */
  effective: number;
  discount_pct: number;
  trial_days: number;
  /** Plano gratuito de entrada: por quantos dias vale (nulo nos pagos e no Interno). */
  free_days: number | null;
  /** Pague pelo uso: sem mensalidade nem limites; os preços ficam na aba dele. */
  usage_based: boolean;
  /** O Interno, da operação: só consulta. */
  protected: boolean;
  cycle: string;
  active: boolean;
  accounts_count: number;
  /** Quantas contas cada limite alcança e quantas delas já pagam; nulo sem contas. */
  reach: Record<LimitKey, { accounts: number; paying: number }> | null;
  features: Record<string, boolean>;
  is_public: boolean;
  purchasable: boolean;
  sort_order: number;
  badge: string | null;
  description: string | null;
  benefits: string[] | null;
  cta_label: string | null;
  monthly_plan_id: number | null;
}
/** As três situações de um plano, com as palavras do Orvya: no site, só para a equipe ou fora do catálogo. */
export const PLAN_SITUATIONS = [
  { value: 'selling', label: 'Vendendo' },
  { value: 'internal', label: 'Interno' },
  { value: 'archived', label: 'Arquivado' },
];
export const planSituation = (p: Pick<OdsPlan, 'active' | 'is_public'>) =>
  PLAN_SITUATIONS[!p.active ? 2 : p.is_public ? 0 : 1];
export interface PlanFeature {
  key: string;
  name: string;
  default_enabled: boolean;
  /** Vale em todos os planos, sem ajuste por plano. */
  base: boolean;
}
export interface PlansProps {
  plans: OdsPlan[];
  featureRows: PlanFeature[];
  monthlyPlans: { id: number; name: string; price: string }[];
  siteUrl: string | null;
  view: string | null;
  counts: { all: number; active: number; inactive: number };
  kpis: { active: number; accounts: number; without_plan: number; forecast: number; ticket: number };
  signup: {
    plan_id: number | null;
    default_plan: string | null;
    plans: { id: number; name: string; price: string; cycle: string }[];
  };
}

export interface UsageTier {
  up_to: number | null;
  price: number;
}
export interface UsagePrice {
  id: number;
  starts_on: string;
  free_envelopes: number;
  free_months: number;
  tiers: UsageTier[];
  overage_price: number;
  minimum: number;
  link_price: number;
  custom_link_price: number;
  status: 'current' | 'scheduled' | 'past';
  editable: boolean;
  examples: { envelopes: number; total: number }[];
}
export interface UsageProps {
  prices: UsagePrice[];
  inUse: boolean;
  firstMonth: string;
  noticeDays: number;
  maxTiers: number;
  newAccountCap: number;
  newAccountLinkCap: number;
}

export type CouponStatus = 'active' | 'inactive' | 'scheduled' | 'expired' | 'exhausted';
export type CouponCycle = 'monthly' | 'yearly';
export interface OdsCoupon {
  id: number;
  code: string;
  discount_pct: number;
  description: string | null;
  starts_at: string | null;
  ends_at: string | null;
  /** "aaaa-mm-ddThh:mm" no horário de Brasília. */
  starts_at_local: string | null;
  ends_at_local: string | null;
  max_redemptions: number | null;
  plan_ids: number[];
  plan_names: string[];
  cycles: CouponCycle[];
  active: boolean;
  /** Usos confirmados e pedidos aguardando pagamento, que seguram vaga no limite. */
  used: number;
  held: number;
  status: CouponStatus;
}
export interface CouponPlan {
  id: number;
  name: string;
  active: boolean;
  /** Preço por ciclo já com o desconto do plano. */
  prices: Partial<Record<CouponCycle, number>>;
}
export interface CouponsProps {
  coupons: OdsCoupon[];
  plans: CouponPlan[];
  view: string;
  counts: { all: number; active: number; inactive: number };
  maxPct: number;
  minCharge: number;
}

export interface OdsPartner {
  id: number;
  name: string;
  document: string | null;
  email: string | null;
  phone: string | null;
  code: string;
  coupon_id: number | null;
  coupon: string | null;
  commission_pct: number;
  status: 'active' | 'inactive';
  notes: string | null;
  link: string;
  report: { accounts: number; paying: number; payments: number; revenue: number; commission: number } | null;
}
export interface PartnersProps {
  month: string;
  months: string[];
  partners: OdsPartner[];
  coupons: { value: number; label: string }[];
  totals: { revenue: number; commission: number; accounts: number };
}
