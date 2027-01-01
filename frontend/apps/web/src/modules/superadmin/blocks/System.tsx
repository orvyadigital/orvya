import { useEffect, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Banner, Button, CopyButton, Dropdown, Icon, PageHeader, Tabs } from '@orvya/ui';
import { useUrlTab } from '../kit';
import { useConfirmDetails, type ConfirmDetails } from './confirm';
import { retryAllJobs } from './FailedJobs';

/**
 * Sistema de um app: o que está rodando, os erros e a troca de versão. A mesma página nos dois; o uso da máquina, que é uma
 * só, fica no Painel geral.
 */
export function SystemLayout({
  actions,
  alerts,
  versions,
  ready,
  children,
}: {
  actions?: ReactNode;
  /** Avisos que valem para a página toda (troca em andamento, agente, manutenção). */
  alerts?: ReactNode;
  versions: ReactNode;
  /** Os dados chegaram: a partir daí o `#jobs` do endereço encontra o cartão. */
  ready: boolean;
  children: ReactNode;
}) {
  const [tab, setTab] = useUrlTab(['overview', 'versions'] as const);
  const { hash } = useLocation();
  useEffect(() => {
    if (ready && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [ready, hash]);
  return (
    <>
      <PageHeader title="Sistema" actions={actions} />
      <div className="mb-5 flex flex-col gap-3 empty:hidden">{alerts}</div>
      <Tabs
        ariaLabel="Seções do sistema"
        className="mb-5"
        value={tab}
        onChange={setTab}
        items={[
          { key: 'overview', label: 'Visão geral', icon: <Icon name="th-large" /> },
          { key: 'versions', label: 'Versões', icon: <Icon name="code-merge" /> },
        ]}
      />
      {tab === 'versions' ? (
        versions
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">{children}</div>
      )}
    </>
  );
}

/** O app em manutenção; é na Configuração dele que se desliga. */
export const MaintenanceBanner = ({ to, action }: { to: string; action?: ReactNode }) => (
  <Banner tone="warning" title="Modo manutenção ativo" action={action}>
    Quem usa o app vê a página de manutenção. Para voltar ao normal, abra{' '}
    <Link to={to}>Configurações › Manutenção</Link>.
  </Banner>
);

/** Sem o agente no servidor, os pedidos de troca de versão não saem do lugar. */
export const AgentBanner = ({ command }: { command: string }) => (
  <Banner
    tone="warning"
    title="Agente de troca de versão não instalado"
    action={<CopyButton size="sm" text={command} label="Copiar o comando" />}
  >
    Os pedidos de versão ficam aguardando. No servidor, na pasta da instalação, rode uma vez:{' '}
    <code>{command}</code>
  </Banner>
);

export const SYSTEM_CONFIRM: Record<string, ConfirmDetails> = {
  'clear-cache': {
    title: 'Limpar o cache?',
    body: [
      'Configuração, rotas e telas guardadas se refazem sozinhas. As sessões e as filas não são afetadas; as próximas páginas demoram um pouco mais.',
    ],
    confirm: 'Limpar cache',
  },
  'restart-workers': {
    title: 'Reiniciar as filas?',
    body: [
      'Cada fila termina a tarefa em andamento e reinicia com o código e a configuração atuais. As pendentes continuam na fila: nada se perde.',
      'Envios demoram alguns segundos a mais enquanto elas voltam.',
    ],
    confirm: 'Reiniciar as filas',
  },
};

/** Ações do sistema e a troca de versão, no alto da página. */
export function SystemActions({
  actions,
  failedJobs,
  pending,
  releasing,
  onAction,
  onRelease,
}: {
  actions: { key: string; label: string }[];
  failedJobs: number;
  pending: boolean;
  /** Já há uma troca de versão em andamento. */
  releasing: boolean;
  onAction: (key: string) => void;
  onRelease: () => void;
}) {
  const ask = useConfirmDetails();
  const act = async (key: string) => {
    const confirm = key === 'retry-failed' ? retryAllJobs(failedJobs) : SYSTEM_CONFIRM[key];
    if (!confirm || (await ask(confirm))) onAction(key);
  };
  return (
    <>
      <Dropdown
        align="end"
        items={actions.map(({ key, label }) => ({
          label,
          disabled: pending || (key === 'retry-failed' && !failedJobs),
          onClick: () => void act(key),
        }))}
        trigger={(props) => (
          <Button variant="outline" {...props} loading={pending}>
            Ações <Icon name="angle-down" aria-hidden />
          </Button>
        )}
      />
      <Button
        disabled={releasing}
        title={releasing ? 'Aguarde a troca de versão em andamento terminar.' : undefined}
        onClick={onRelease}
      >
        Alterar versão
      </Button>
    </>
  );
}
