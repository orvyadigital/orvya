import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';

/** Conta do Claude do escritório, conectada por um administrador. */
export interface ClaudeConnection {
  /** O Orvya IA está disponível no escritório: sem isso, o Claude não aparece em Integrações. */
  enabled: boolean;
  connected: boolean;
  /** A Anthropic recusou a conta: é preciso conectar de novo. */
  refused: boolean;
  tokenLast4: string | null;
  connectedAt: string | null;
}

export const CLAUDE_KEY = ['captain', 'claude'] as const;

/** Só administradores consultam: para os demais, a API recusaria (403). */
export function useClaudeConnection() {
  return useQuery({
    queryKey: CLAUDE_KEY,
    queryFn: ({ signal }) =>
      api.get<ClaudeConnection>('/captain/claude/connection', undefined, { signal }),
    enabled: usePerms().can('admin.access'),
    staleTime: 60_000,
    retry: false,
  });
}
