// A cor de cada atividade do ODSign. O nome dela e o do alvo já vêm de lá (`App\Support\ActivityLabels`).
export type ActionTone = 'success' | 'danger' | 'warning' | 'info' | 'neutral';

export function actionTone(action: string): ActionTone {
  if (
    action === 'deleted' ||
    action === 'suspended_overdue' ||
    action === 'checkout_paid_after_cancel' ||
    action === 'seal_certificate_removed'
  )
    return 'danger';
  if (action.startsWith('impersonate')) return 'warning';
  if (
    [
      'created',
      'restored',
      'signup',
      'oauth_connected',
      'checkout_paid',
      'reactivated_paid',
      'reactivated_plan',
      'trial_started',
    ].includes(action)
  )
    return 'success';
  if (
    [
      'oauth_disconnected',
      'plan_canceled',
      'usage_canceled',
      'usage_declined',
      'pix_auto_off',
      'checkout_uncertain',
      'free_ended',
      'trial_ended',
      'plan_ended',
      'plan_refunded',
      'account_deletion_requested',
    ].includes(action)
  )
    return 'warning';
  if (action === 'login' || action === 'logout') return 'neutral';
  return 'info';
}
