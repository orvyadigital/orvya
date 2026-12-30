import { useId, type ReactNode } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Banner, Button, Icon, IconButton, Switch, useToast } from '@orvya/ui';
import { errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { disablePush, enablePush, testPush, useChatPrefs, usePushState } from './browserPush';

/** Liga e desliga as notificações neste navegador, com o aviso do que deu errado. */
export function usePushToggle() {
  const me = useMe();
  const toast = useToast();
  return useMutation({
    mutationFn: (on: boolean) => (on ? enablePush(me.user.id) : disablePush()),
    onError: (e) => toast.error(errorMessage(e)),
  });
}

function Setting({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: (labelId: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-h-12 items-center gap-3 px-4 py-2">
      <div className="min-w-0 flex-1">
        <p id={id} className="m-0 text-sm text-foreground">
          {title}
        </p>
        {description && <p className="m-0 text-xs text-muted-foreground">{description}</p>}
      </div>
      {children(id)}
    </div>
  );
}

function Toggle({
  title,
  description,
  checked,
  disabled,
  onChange,
}: {
  title: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Setting title={title} description={description}>
      {() => (
        <Switch
          checked={checked}
          disabled={disabled}
          onChange={onChange}
          label={<span className="sr-only">{title}</span>}
        />
      )}
    </Setting>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section aria-label={title} className="border-t border-border py-2 first:border-t-0">
    <h3 className="m-0 px-4 pt-2 pb-1 text-xs font-normal text-muted-foreground">{title}</h3>
    {children}
  </section>
);

/** Notificações das conversas, no lugar da lista, como nas configurações do WhatsApp Web. */
export function NotificationsPanel({ onBack }: { onBack: () => void }) {
  const me = useMe();
  const push = usePushState();
  const toggle = usePushToggle();
  const toast = useToast();
  const { prefs, save } = useChatPrefs();
  const test = useMutation({ mutationFn: testPush, onError: (e) => toast.error(errorMessage(e)) });
  const on = push === 'on';
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-14 shrink-0 items-center gap-1 pr-3 pl-1.5">
        <IconButton
          label="Fechar notificações"
          variant="ghost"
          className="no-fill wa-head-button"
          autoFocus
          onClick={onBack}
        >
          <Icon name="arrow-left" />
        </IconButton>
        <h2 className="m-0 min-w-0 flex-1 truncate font-heading text-[18px]">Notificações</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {push === 'denied' && (
          <Banner tone="gray" className="mx-4 mb-2" title="Notificações bloqueadas neste navegador">
            Libere as notificações do Orvya no ícone ao lado do endereço da página e recarregue a tela.
          </Banner>
        )}
        {push === 'unsupported' && (
          <Banner tone="gray" className="mx-4 mb-2" title="Este navegador não recebe notificações">
            Use uma versão atual do Chrome, Edge, Firefox ou Safari, fora da janela anônima.
          </Banner>
        )}
        <Group title="Mensagens">
          <Toggle
            title="Mostrar notificações"
            description="Neste navegador, mesmo com o Orvya fechado."
            checked={toggle.isPending ? toggle.variables : on}
            disabled={toggle.isPending || !!me.impersonation || (push !== 'on' && push !== 'off')}
            onChange={(next) => toggle.mutate(next)}
          />
          <Toggle
            title="Mostrar notificações de reações"
            checked={prefs.reactions}
            onChange={(reactions) => save({ reactions })}
          />
          <Toggle title="Reproduzir som" checked={prefs.sound} onChange={(sound) => save({ sound })} />
        </Group>
        <Group title="Geral">
          <Toggle
            title="Mostrar prévia"
            description="Uma prévia do texto das mensagens será exibida nas notificações. Em processo com segredo de justiça, ela nunca aparece."
            checked={prefs.preview}
            onChange={(preview) => save({ preview })}
          />
          <Toggle
            title="Reproduzir sons ao enviar mensagens"
            checked={prefs.sendSound}
            onChange={(sendSound) => save({ sendSound })}
          />
          <Setting title="Enviar notificação de teste">
            {(id) => (
              <Button
                size="sm"
                variant="outline"
                aria-describedby={id}
                disabled={!on}
                loading={test.isPending}
                onClick={() => test.mutate()}
              >
                Enviar
              </Button>
            )}
          </Setting>
        </Group>
        <p className="m-0 border-t border-border px-4 pt-3 text-xs text-muted-foreground">
          Para receber notificações, verifique se elas estão ativadas nas configurações do seu navegador e do
          dispositivo.
        </p>
      </div>
    </div>
  );
}
