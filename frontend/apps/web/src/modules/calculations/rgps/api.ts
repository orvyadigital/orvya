import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { BadgeTone } from '@orvya/ui';
import { api, ApiError, errorMessage, fileErrorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';

/** Cálculos previdenciários (RGPS) feitos pela API da Fábrica de Cálculos do TRF3 (docs/modulos/calculos-previdenciarios.md). */
export type RgpsKind = 'BENEFICIOS' | 'ATRASADOS' | 'VALOR_CAUSA';
export type RgpsStatus = 'DRAFT' | 'QUEUED' | 'RUNNING' | 'COMPUTED' | 'FAILED';
export type PdfPart = 'tempo' | 'rmi' | 'atrasados' | 'alcada';

export interface RgpsDetail<I = Record<string, unknown>, R = unknown> {
  id: string;
  kind: RgpsKind;
  kindLabel: string;
  description: string;
  status: RgpsStatus;
  input: I;
  /** acessoriosSeparados: nos atrasados, os acessórios não seguem o principal nem quando os critérios coincidem. */
  options: { calcularRmi?: boolean; porGrupos?: boolean; acessoriosSeparados?: boolean };
  result: R | null;
  messages: string[];
  error: { code: string | null; message: string } | null;
  permalinks: Partial<Record<'tempo' | 'rmi' | 'atrasados', string>>;
  pdfs: { part: PdfPart; label: string; name: string; pages: number | null; size: number | null }[];
  summary: { label: string; value: string | null } | null;
  matter: { id: string; title: string } | null;
  contact: { id: string; name: string } | null;
  canManage: boolean;
  createdAt: string;
  updatedAt: string;
  queuedAt: string | null;
  /** Na fila há mais tempo do que uma tentativa pode levar, pelo relógio do servidor: só um novo envio traz o resultado. */
  stalled?: boolean;
  computedAt: string | null;
}

export interface RgpsIntegrationStatus {
  /** Ligada e com chave: as calculadoras da Fábrica podem calcular. */
  active: boolean;
  /** Ligada (mesmo sem chave): as tabelas públicas de índices respondem. */
  tables: boolean;
  message: string | null;
}

export const RGPS_STATUS_LABEL: Record<RgpsStatus, string> = {
  DRAFT: 'Rascunho',
  QUEUED: 'Na fila da Fábrica',
  RUNNING: 'Calculando na Fábrica',
  COMPUTED: 'Calculado',
  FAILED: 'Falhou',
};

export const RGPS_STATUS_TONE: Record<RgpsStatus, BadgeTone> = {
  DRAFT: 'neutral',
  QUEUED: 'info',
  RUNNING: 'info',
  COMPUTED: 'success',
  FAILED: 'danger',
};

/** Rota da calculadora de cada tipo salvo. */
export const rgpsPath = (kind: RgpsKind, id?: string) => {
  const base = kind === 'BENEFICIOS' ? '/app/calculos/rgps/beneficios' : '/app/calculos/rgps/atrasados';
  return id ? `${base}/${id}` : base;
};

export const isRunning = (status?: RgpsStatus) => status === 'QUEUED' || status === 'RUNNING';

/** A tela nova só aparece com a chave do /auth/me (uma API anterior ao módulo não envia a chave). */
export function useRgpsEnabled() {
  const me = useMe();
  return me.features.rgpsCalculations === true;
}

export function useRgpsIntegration(enabled = true) {
  return useQuery({
    queryKey: ['rgps', 'status'],
    enabled,
    staleTime: 60_000,
    queryFn: ({ signal }) => api.get<RgpsIntegrationStatus>('/rgps/status', undefined, { signal }),
  });
}

export type ReadingType =
  'cnis' | 'carta' | 'rdctc' | 'pap' | 'prevjud' | 'calc-tempo' | 'calc-rmi' | 'calc-atrasados';

type ReadingState =
  { state: 'idle' } | { state: 'running'; fileName: string } | { state: 'failed'; error: string };

/** Consultas seguidas sem resposta (rede ou servidor) antes de desistir: a leitura continua na fila enquanto isso. */
const READING_MAX_FAILURES = 6;
const isTransient = (e: unknown) => !(e instanceof ApiError) || e.status >= 500 || e.status === 429;

/**
 * Leitura de documento pela Fábrica (CNIS, carta de concessão, RDCTC, PAP, PrevJud ou arquivo .calc): envia o arquivo,
 * acompanha o job e devolve o resultado para a tela usar. Nada é gravado até a pessoa salvar o cálculo.
 */
export function useReading<T>(onDone: (result: T) => void) {
  const [reading, setReading] = useState<ReadingState>({ state: 'idle' });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const done = useRef(onDone);
  done.current = onDone;
  // Muda a cada envio e ao sair da tela: a resposta que chegar depois não é mais desta leitura.
  const current = useRef(0);
  useEffect(
    () => () => {
      current.current++;
      clearTimeout(timer.current);
    },
    [],
  );
  const poll = (run: number, id: string, attempt = 0, failures = 0) => {
    timer.current = setTimeout(
      async () => {
        try {
          const r = await api.get<{
            state: 'running' | 'done' | 'failed';
            result?: T;
            error?: string;
          }>(`/rgps/readings/${id}`);
          if (run !== current.current) return;
          if (r.state === 'running') {
            if (attempt > 150)
              setReading({
                state: 'failed',
                error: 'A leitura demorou mais que o esperado. Envie o arquivo de novo.',
              });
            else poll(run, id, attempt + 1);
            return;
          }
          if (r.state === 'failed') {
            setReading({ state: 'failed', error: r.error ?? 'A leitura não foi concluída.' });
            return;
          }
          setReading({ state: 'idle' });
          done.current(r.result as T);
        } catch (e) {
          if (run !== current.current) return;
          if (isTransient(e) && failures + 1 < READING_MAX_FAILURES) poll(run, id, attempt + 1, failures + 1);
          else setReading({ state: 'failed', error: errorMessage(e) });
        }
      },
      attempt < 5 ? 1500 : 3000,
    );
  };
  const start = async (type: ReadingType, file: File) => {
    clearTimeout(timer.current);
    const run = ++current.current;
    setReading({ state: 'running', fileName: file.name });
    try {
      const form = new FormData();
      form.append('file', file);
      const r = await api.upload<{ id: string }>(`/rgps/readings/${type}`, form);
      if (run === current.current) poll(run, r.id);
    } catch (e) {
      if (run === current.current) setReading({ state: 'failed', error: fileErrorMessage(e) });
    }
  };
  return { reading, start };
}

// ------------------------------------------------------------------ formatos

export const brl = (value: string | number | null | undefined) =>
  value === null || value === undefined || value === ''
    ? '—'
    : Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const dateBR = (iso?: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');

export const ymBR = (ym?: string | null) => (ym ? ym.slice(0, 7).split('-').reverse().join('/') : '—');

/** Número em pt-BR com casas fixas (fatores, percentuais). */
export const num = (value: number | null | undefined, digits = 2) =>
  value === null || value === undefined || !Number.isFinite(value)
    ? '—'
    : value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Data local de hoje (America/Sao_Paulo) em ISO. */
export const todayIso = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
