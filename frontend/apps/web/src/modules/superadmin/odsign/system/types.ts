// O Sistema do ODSign, como ele entrega (`SystemController::dashboard` de lá).

export type ReleaseStatus = 'pending' | 'running' | 'success' | 'failed' | 'canceled';
export interface Release {
  id: number;
  version: string;
  previous_version: string | null;
  notes: string;
  changes: string[] | null;
  status: ReleaseStatus;
  status_label: string;
  log: string | null;
  requested_by: string | null;
  created_at: string | null;
  finished_at: string | null;
}
export interface ReleaseStatusResponse {
  version: string;
  active: { id: number; status: ReleaseStatus; log: string | null } | null;
}
export interface HealthCheck {
  ok: boolean | null;
  error?: string | null;
  driver?: string;
  disk?: string;
  pending?: number | null;
  failed?: number | null;
}
export interface SystemData {
  health: Record<string, HealthCheck>;
  details: {
    app_version: string;
    laravel: string;
    php: string;
    environment: string;
    debug: boolean;
    maintenance: boolean;
    qpdf: boolean;
    gotenberg: boolean;
    hosting?: 'docker' | 'shared';
  };
  integrations: {
    type: string;
    active: boolean;
    /** O último teste; vazio sem teste. */
    ok: boolean | null;
    last_error: string | null;
    tested_at: string | null;
    /** Configurada no servidor, sem passar pelo painel. */
    env: boolean;
  }[];
  errors: { at: string | null; level: string; message: string; exception: string | null }[];
  actions: Record<string, string>;
  /** Link de acesso durante a manutenção (null fora dela). */
  maintenanceUrl: string | null;
  deployAgent: boolean;
  /** A IA escreve os textos da versão. */
  releaseAi: boolean;
  releases: Release[];
}
export interface GitStatus {
  repo: boolean;
  branch?: string;
  head?: string;
  pending?: number;
  files?: string[];
  ahead?: number;
  behind?: number;
  /** O ramo existe no GitHub. */
  remote?: boolean;
  fetched?: boolean;
  checked_at?: string | null;
  error?: string | null;
  /** A troca de versão exige tudo enviado ao GitHub. */
  required: boolean;
}

export interface FailedJob {
  id: number;
  uuid: string;
  queue: string;
  job: string;
  error: string;
  failed_at: string | null;
}
export interface QueuedProof {
  id: number;
  kind_label: string;
  status: 'pending' | 'failed';
  account: { id: number; name: string } | null;
  envelope: string | null;
  attempts: number;
  error: string | null;
  last_attempt_at: string | null;
  next_attempt_at: string | null;
}
export interface Queue<T> {
  total: number;
  items: T[];
}
export interface SystemProps {
  system: SystemData;
  failedJobs: Queue<FailedJob>;
  proofs: Queue<QueuedProof>;
}
