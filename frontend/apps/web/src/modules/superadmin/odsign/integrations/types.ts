// Formato das Integrações do Superadmin do ODSign (`Pages/Superadmin/Integrations.vue` de lá).

export type Credential = string | number | boolean | null;
export interface OdsIntegration {
  type: string;
  active: boolean;
  /** Os segredos vêm mascarados: `••••` e, nos longos, os 4 últimos caracteres. */
  credentials: Record<string, Credential>;
  last_tested_at: string | null;
  last_test_ok: boolean | null;
  last_error: string | null;
}
export interface TsaInfo {
  url: string;
  ca_fingerprint: string | null;
  tsa_fingerprint: string | null;
  test_pending: boolean;
  test_result: string | null;
  tries: number;
  min_interval_ms: number;
}
export interface SealCertificate {
  id: number;
  status: string;
  status_label: string;
  subject_name: string | null;
  cnpj: string | null;
  issuer_name: string | null;
  fingerprint_sha256: string | null;
  not_before: string | null;
  not_after: string | null;
  policy_oids: string[];
  profile: string | null;
  is_development: boolean;
  key_type: string | null;
  revocation_status: string | null;
  revocation_checked_at: string | null;
  uploaded_at: string | null;
  uploaded_by: string | null;
  retired_at: string | null;
  retired_by: string | null;
  password_configured: boolean;
}
export interface SealCheck {
  key: string;
  label: string;
  ok: boolean | null;
  detail: string;
}
export interface SealInfo {
  certificate: SealCertificate | null;
  history: SealCertificate[];
  operator_cnpj: string | null;
  report: SealCheck[] | null;
  dev_allowed: boolean;
  roots: number;
  policy: string;
  has_sample: boolean;
}
export interface OAuthClient {
  id: number;
  name: string;
  client_id: string;
  active: boolean;
  redirect_uris: string[];
  events_url: string | null;
  scopes: string[];
  active_connections: number;
  last_event: { event: string; at: string | null; ok: boolean; error: string | null } | null;
  failures_24h: number;
}
export interface IntegrationsProps {
  integrations: Record<string, OdsIntegration>;
  mailAddress: string | null;
  webhookUrl: string;
  webhookTestUrl: string;
  onedriveRedirect: string;
  dropboxRedirect: string;
  microsoftRedirect: string;
  /** Sem nenhum evento, `counts` vem como lista vazia. */
  conversionFeed: { user: string; url: string; counts: Record<string, number> | [] };
  envFallback: Record<string, boolean>;
  gitRemote: { url: string | null; branch: string } | null;
  tsa: Record<string, TsaInfo>;
  seal: SealInfo;
  google: { redirect_uri: string; drive_redirect_uri: string; origin: string; domain: string };
  apple: { bundle_id: string; team_id: string | null; redirect_uri: string };
  oauthClients: OAuthClient[];
  ai: {
    default_model: string;
    month: {
      readings: number | string;
      failed: number | string | null;
      cost_usd: number | string;
      avg_ms: number | string;
    } | null;
  };
}
