import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import type { ConnectionState } from '@/modules/connections/PersonalAccountCard';

/** Conta do Claude do escritório, conectada por um administrador. */
export interface ClaudeConnection extends ConnectionState {
  /** O Orvya IA está disponível no escritório. */
  enabled: boolean;
  tokenLast4: string | null;
  connectedAt: string | null;
}

export const CLAUDE_KEY = ['captain', 'claude'] as const;

/** Só administradores consultam: para os demais, a API recusaria (403). */
export function useClaudeConnection(enabled = true) {
  return useQuery({
    queryKey: CLAUDE_KEY,
    queryFn: ({ signal }) =>
      api.get<ClaudeConnection>('/captain/claude/connection', undefined, { signal }),
    enabled: usePerms().can('admin.access') && enabled,
    staleTime: 60_000,
    retry: false,
  });
}
