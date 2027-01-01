import { useNavigate } from 'react-router-dom';
import { draftRegistry, Icon, useConfirm, useToast } from '@orvya/ui';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import { SidebarMenuButton, useSidebar } from '@orvya/ui/shadcn/sidebar';
import { api, errorMessage } from '@/lib/api';
import { useMe, usePerms, useRefreshMe, type Me } from '@/lib/auth';
import { sessionContext } from '@/lib/sessionContext';
import { ShellTile, SwitchArrows } from './ShellFrame';

/** Embaixo do nome do escritório: o plano dele ou o teste grátis. */
function officeDescription(me: Me) {
  if (me.tenant?.status === 'TRIAL') return 'Teste grátis';
  const plan = me.plan?.limits.planName;
  return plan ? `Plano ${plan}` : 'Escritório';
}

/**
 * O escritório aberto, no topo do menu, como o seletor de apps do Console admin (01/01/2027, pedido do dono): a lista
 * troca de escritório, para quem participa de mais de um, e leva às configurações dele. Com o menu recolhido, só o ícone.
 */
export function OfficeSwitch() {
  const me = useMe();
  const perms = usePerms();
  const navigate = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const refresh = useRefreshMe();
  const { state, isMobile, setOpenMobile } = useSidebar();
  const collapsed = state === 'collapsed' && !isMobile;
  if (!me.tenant) return null;
  const { id: current, name } = me.tenant;
  const description = officeDescription(me);
  const offices = me.memberships.length > 1 ? me.memberships : [];
  const settings = perms.can('admin.access');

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

  const office = (
    <>
      <ShellTile>
        <Icon name="building" />
      </ShellTile>
      <span className="grid min-w-0 flex-1 text-left leading-tight">
        <span className="truncate text-sm font-semibold">{name}</span>
        <span className="truncate text-xs text-muted-foreground">{description}</span>
      </span>
    </>
  );
  // Sem outro escritório nem acesso às configurações, não há o que abrir.
  if (!offices.length && !settings)
    return (
      <div className="flex h-12 items-center gap-2 px-2 group-data-[collapsible=icon]:hidden">{office}</div>
    );
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        {collapsed ? (
          <SidebarMenuButton
            tooltip={name}
            aria-label={`Escritório: ${name}`}
            className="cursor-pointer border-0 bg-transparent"
          >
            <Icon name="building" />
          </SidebarMenuButton>
        ) : (
          <SidebarMenuButton
            data-app-switch=""
            aria-label={`Escritório: ${name}, ${description}`}
            size="lg"
            className="cursor-pointer gap-2 border-0 px-2"
          >
            {office}
            <SwitchArrows />
          </SidebarMenuButton>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={collapsed ? 'right' : 'bottom'}
        align="start"
        sideOffset={collapsed ? 8 : 4}
        className={collapsed ? undefined : 'w-(--radix-dropdown-menu-trigger-width)'}
      >
        {offices.map((m) => (
          <DropdownMenuItem
            key={m.tenantId}
            disabled={m.tenantId === current}
            onSelect={() => void switchTenant(m.tenantId)}
          >
            <Icon name="building" />
            <span className="min-w-0 truncate">{m.tenantName}</span>
            {m.tenantId === current && <Icon name="check" className="ml-auto" />}
          </DropdownMenuItem>
        ))}
        {offices.length > 0 && settings && <DropdownMenuSeparator />}
        {settings && (
          <DropdownMenuItem
            onSelect={() => {
              setOpenMobile(false);
              navigate('/app/config');
            }}
          >
            <Icon name="cog" />
            Configurações do escritório
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
