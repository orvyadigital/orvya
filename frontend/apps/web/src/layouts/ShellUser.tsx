import { forwardRef, type ComponentProps } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, draftRegistry, Icon, useConfirm, useToast } from '@orvya/ui';
import { ChevronDownIcon } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuSeparator } from '@orvya/ui/shadcn/dropdown-menu';
import { api, errorMessage } from '@/lib/api';
import { useMe, useRefreshMe, useSignOut, type Me } from '@/lib/auth';
import { sessionContext } from '@/lib/sessionContext';

/*
 * Peças da conta da pessoa: o botão do menu no cabeçalho do Portal do Cliente, a troca de escritório ou de portal e o
 * "Sair", comum a todas as molduras. No app e no Console admin, a conta fica no pé do menu (ShellFrame.tsx).
 */

/** "Sair": pergunta antes de descartar rascunho, encerra a sessão e vai para o login. */
export function useShellSignOut() {
  const navigate = useNavigate();
  const signOut = useSignOut();
  const confirm = useConfirm();
  const toast = useToast();
  return async () => {
    try {
      if (!(await draftRegistry.requestExit(confirm))) return;
      await signOut();
      navigate('/login');
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
}

/** Um acesso da pessoa: o aplicativo de um escritório ou o Portal do Cliente dele. */
type Access = NonNullable<Me['accesses']>[number];

const accessName = (access: Access) =>
  access.portal ? `Portal do Cliente · ${access.tenantName}` : access.tenantName;

/** Os acessos da pessoa e a troca entre eles, na mesma sessão, que pergunta antes de descartar rascunho. */
function useAccesses() {
  const me = useMe();
  const navigate = useNavigate();
  const refresh = useRefreshMe();
  const confirm = useConfirm();
  const toast = useToast();
  const accesses: Access[] = me.accesses ?? me.memberships.map((m) => ({ ...m, portal: false }));
  const open = async ({ tenantId, portal }: Access) => {
    if (!(await draftRegistry.requestExit(confirm))) return;
    const id = toast.loading(portal ? 'Abrindo o Portal do Cliente…' : 'Trocando de escritório…');
    try {
      await api.post('/auth/switch-tenant', { tenantId });
      sessionContext.approveTransition();
      draftRegistry.discardAll();
      await refresh();
      navigate(portal ? '/portal' : '/app/workspace');
      toast.success(portal ? 'Portal do Cliente aberto.' : 'Escritório alterado.', { id });
    } catch (error) {
      toast.error(errorMessage(error), { id });
    }
  };
  return { accesses, isOpen: (access: Access) => access.tenantId === me.tenant?.id, open };
}

/** A troca no menu da conta, no app e no Portal do Cliente: só para quem tem outro acesso, com o aberto marcado. */
export function AccessItems() {
  const { accesses, isOpen, open } = useAccesses();
  if (accesses.every(isOpen)) return null;
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuGroup aria-label="Escritórios">
        {accesses.map((access) => (
          <DropdownMenuItem
            key={access.tenantId}
            disabled={isOpen(access)}
            onSelect={() => void open(access)}
          >
            <Icon name={isOpen(access) ? 'check' : access.portal ? 'address-book' : 'building'} />
            <span className="min-w-0 truncate">{accessName(access)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
    </>
  );
}

/** Os outros acessos da pessoa onde o aberto não serve: o escritório bloqueado e o portal fora do plano. */
export function OtherAccessButtons(props: Pick<ComponentProps<typeof Button>, 'size' | 'block'>) {
  const { accesses, isOpen, open } = useAccesses();
  return (
    <>
      {accesses
        .filter((access) => !isOpen(access))
        .map((access) => (
          <Button key={access.tenantId} variant="outline" {...props} onClick={() => void open(access)}>
            {accessName(access)}
          </Button>
        ))}
    </>
  );
}

/**
 * Botão do menu da pessoa no cabeçalho do Portal do Cliente: o ícone
 * circle-user-round no tamanho dos demais do cabeçalho (31/12/2026, pedido do dono; antes, a foto ou as iniciais), o
 * primeiro nome e a seta. No celular e sem `showName`, o nome não aparece. Os
 * 4 px entre as peças vêm da regra global dos botões em global.css, que vence o `gap-*`; as margens do nome completam a
 * conta. No hover e com o menu aberto, só o fundo muda, para o cinza claro, com as pontas redondas (o `!` vence o canto que
 * o global.css dá aos botões só de ícone). O nome acessível é o completo e vem do conteúdo, sem `aria-label` (WCAG 2.5.3):
 * o que não aparece fica para leitores de tela. É o gatilho do `DropdownMenu` do shadcn (`asChild`), que acrescenta
 * `aria-haspopup` e `aria-expanded`.
 */
export const ShellProfileButton = forwardRef<
  HTMLButtonElement,
  ComponentProps<typeof Button> & {
    /** Nome completo. */
    name: string;
    showName?: boolean;
  }
>(function ShellProfileButton({ name, showName = false, className, ...props }, ref) {
  const [first = '', ...rest] = name.trim().split(/\s+/);
  return (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      size="icon-sm"
      data-profile-button=""
      className={cn(
        'ml-0! h-9 w-auto min-w-9 shrink-0 gap-1 rounded-full! px-0.5 hover:bg-secondary! aria-expanded:bg-secondary!',
        showName && 'md:pr-2 md:pl-1.5',
        className,
      )}
      {...props}
    >
      <Icon name="circle-user-round" aria-hidden className="size-[22.5px]!" />
      <span
        className={
          showName
            ? 'max-w-40 truncate text-sm font-normal md:ml-1 text-foreground max-md:sr-only'
            : 'sr-only'
        }
      >
        {showName ? first : name}
      </span>
      {showName && rest.length > 0 && <span className="sr-only"> {rest.join(' ')}</span>}
      <ChevronDownIcon aria-hidden className="size-4! ml-px! max-md:hidden" />
    </Button>
  );
});
