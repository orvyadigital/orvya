import { forwardRef, type ComponentProps } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar, Button, draftRegistry, useConfirm, useToast } from '@orvya/ui';
import { ChevronDownIcon } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import { errorMessage } from '@/lib/api';
import { useSignOut } from '@/lib/auth';

/*
 * Peças da conta da pessoa comuns aos shells (escritório, Super Admin e Portal do Cliente): o botão do menu no cabeçalho
 * e o "Sair".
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

/**
 * Botão do menu da pessoa no cabeçalho, o mesmo no escritório e no Portal do Cliente: o avatar (a foto ou as iniciais), o
 * primeiro nome e a seta, como no HubSpot (30/12/2026, pedido do dono; de 26/11 a 30/12, só o nome e a seta). O avatar
 * tem 24 px ao lado do nome (`showName`, no computador) e 30 px onde o nome não aparece (no celular e sem `showName`). Os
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
    /** Texto do botão (o nome acessível); padrão: `name` (ex.: o apelido da pessoa). */
    label?: string;
    showName?: boolean;
    /** Endereço da foto; sem ela, as iniciais do nome. */
    photo?: string;
  }
>(function ShellProfileButton({ name, label = name, showName = false, photo, className, ...props }, ref) {
  const [first = '', ...rest] = label.trim().split(/\s+/);
  return (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      size="icon-sm"
      data-profile-button=""
      className={cn(
        'ml-0! h-9 w-auto shrink-0 gap-1 rounded-full! px-0.5 hover:bg-secondary! aria-expanded:bg-secondary!',
        showName && 'md:pr-2 md:pl-1.5',
        className,
      )}
      {...props}
    >
      <Avatar name={name} src={photo} decorative className={cn('size-7.5', showName && 'md:size-6')} />
      <span
        className={
          showName
            ? 'max-w-40 truncate text-sm font-normal md:ml-1 text-foreground max-md:sr-only'
            : 'sr-only'
        }
      >
        {showName ? first : label}
      </span>
      {showName && rest.length > 0 && <span className="sr-only"> {rest.join(' ')}</span>}
      <ChevronDownIcon aria-hidden className="size-4! ml-px! max-md:hidden" />
    </Button>
  );
});
