import { onDeviceClock, type PasswordResetChallenge } from '@orvya/shared';
import { api } from '@/lib/api';
import type { ResetRequest } from './RecoveryLayout';

/** Pede o código. O servidor responde igual para um e-mail sem conta, para não revelar quem tem uma. */
export async function requestReset(email: string): Promise<ResetRequest> {
  const challenge = await api.post<PasswordResetChallenge>('/auth/forgot-password', { email });
  return { ...onDeviceClock(challenge), email };
}
