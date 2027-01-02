import { useNavigate } from 'react-router-dom';
import { Icon } from '@orvya/ui';
import { BookOpen, CreditCardIcon, ShieldIcon, SupportIcon, UserIcon } from '@orvya/ui/icons';
import { DropdownMenuItem, DropdownMenuSeparator } from '@orvya/ui/shadcn/dropdown-menu';
import { useMe, usePerms } from '@/lib/auth';
import { siteUrl } from '@/lib/siteLinks';
import { FIRST_STEPS_PATH, useFirstStepsAvailable } from '@/modules/firstSteps/api';
import { ShellAccountMenu } from './ShellFrame';
import { AccessItems } from './ShellUser';

/**
 * A conta no pé do menu do escritório: o tema, o perfil, o plano, a ajuda, a troca de escritório ou a ida ao Portal do
 * Cliente, para quem tem outro acesso, e o "Sair".
 */
export function AccountMenu() {
  const me = useMe();
  const perms = usePerms();
  const navigate = useNavigate();
  const firstSteps = useFirstStepsAvailable();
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
      <AccessItems />
      <DropdownMenuSeparator />
    </ShellAccountMenu>
  );
}
