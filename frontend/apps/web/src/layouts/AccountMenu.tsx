import { useNavigate } from 'react-router-dom';
import { draftRegistry, Icon, useConfirm, useToast } from '@orvya/ui';
import { BookOpen, CreditCardIcon, ShieldIcon, SupportIcon, UserIcon } from '@orvya/ui/icons';
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator } from '@orvya/ui/shadcn/dropdown-menu';
import { api, errorMessage } from '@/lib/api';
import { useMe, usePerms, useRefreshMe } from '@/lib/auth';
import { sessionContext } from '@/lib/sessionContext';
import { siteUrl } from '@/lib/siteLinks';
import { FIRST_STEPS_PATH, useFirstStepsAvailable } from '@/modules/firstSteps/api';
import { ShellAccountMenu } from './ShellFrame';

/**
 * A conta no pé do menu do escritório: o tema, o perfil, o plano, a ajuda, a troca de escritório, para quem participa de
 * mais de um, e o "Sair".
 */
export function AccountMenu() {
  const me = useMe();
  const perms = usePerms();
  const navigate = useNavigate();
  const firstSteps = useFirstStepsAvailable();
  const toast = useToast();
  const confirm = useConfirm();
  const refresh = useRefreshMe();
  const switchTenant = async (tenantId: string) => {
    if (!(await draftRegistry.requestExit(confirm))) return;
    const id = toast.loading('Trocando de escritório…');
    try {
      await api.post('/auth/switch-tenant', { tenantId });
      sessionContext.approveTransition();
      draftRegistry.discardAll();
      await refresh();
      navigate('/app/workspace');
      toast.success('Escritório alterado.', { id });
    } catch (e) {
      toast.error(errorMessage(e), { id });
    }
  };
  return (
    <ShellAccountMenu compact>
      <DropdownMenuItem onSelect={() => navigate('/app/profile')}>
        <UserIcon />
        Meu perfil
      </DropdownMenuItem>
      {perms.can('plan.manage') && (
        <DropdownMenuItem onSelect={() => navigate('/app/plan')}>
          <CreditCardIcon />
          Plano de uso
        </DropdownMenuItem>
      )}
      {firstSteps && (
        <DropdownMenuItem onSelect={() => navigate(FIRST_STEPS_PATH)}>
          <Icon name="tasks" aria-hidden />
          Primeiros passos
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onSelect={() => navigate('/app/support')}>
        <SupportIcon />
        Suporte
      </DropdownMenuItem>
      <DropdownMenuItem onSelect={() => window.open(siteUrl('/ajuda'), '_blank', 'noopener,noreferrer')}>
        <BookOpen />
        Central de ajuda
      </DropdownMenuItem>
      {me.user.platformRole !== 'NONE' && !me.impersonation && (
        <DropdownMenuItem onSelect={() => navigate('/superadmin')}>
          <ShieldIcon />
          Console Admin
        </DropdownMenuItem>
      )}
      {me.memberships.length > 1 && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup aria-label="Escritórios">
            {me.memberships.map((m) => (
              <DropdownMenuItem
                key={m.tenantId}
                disabled={m.tenantId === me.tenant?.id}
                onSelect={() => void switchTenant(m.tenantId)}
              >
                <Icon name={m.tenantId === me.tenant?.id ? 'check' : 'building'} />
                <span className="min-w-0 truncate">{m.tenantName}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </>
      )}
      <DropdownMenuSeparator />
    </ShellAccountMenu>
  );
}
