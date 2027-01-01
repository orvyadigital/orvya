import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BackLink, Button, Card, PageHeader } from '@orvya/ui';
import { useOds, useOdsAction, useOdsPage } from '../client';
import { odsPath } from '../paths';
import { OdsLoad } from '../ui';

/**
 * O painel do Atende, em outra aba: a política de segurança daqui (e a de lá) não deixa mostrá-lo dentro desta página. A
 * entrada vale uma vez, por um minuto, e cada clique pede outra.
 */
export default function SupportPage() {
  const q = useOdsPage<{ ready: boolean }>('/atendimento');
  const { canWrite } = useOds();
  const { run, pending } = useOdsAction();
  const [link, setLink] = useState<string | null>(null);
  const enter = async () => {
    setLink(null);
    // Esta rota responde só o endereço, sem o formato das outras ações.
    const result = (await run('POST', '/atendimento/entrada', undefined, { silent: true })) as {
      url?: string;
    } | null;
    if (!result?.url) return;
    const tab = window.open('about:blank', '_blank');
    if (!tab) {
      setLink(result.url);
      return;
    }
    tab.opener = null;
    tab.location.replace(result.url);
  };
  return (
    <>
      <PageHeader title="Atendimento" back={<BackLink to={odsPath.integrations()} label="Integrações" />} />
      <OdsLoad query={q}>
        {(p) => (
          <Card title="Painel do Atende">
            {!p.ready ? (
              <p className="m-0 text-sm">
                Ligue antes a <Link to={odsPath.integrations({ tab: 'atende' })}>integração Atende</Link>.
              </p>
            ) : !canWrite ? (
              <p className="m-0 text-sm text-muted-foreground">
                Seu acesso é só para consulta, e o painel do Atende pede quem pode fazer alterações.
              </p>
            ) : (
              <div className="flex flex-col items-start gap-4">
                <p className="m-0 text-sm text-muted-foreground">
                  Conversas, respostas e configurações do atendimento. Abre em outra aba, já com a sua conta.
                  A entrada vale uma vez: se a aba pedir para entrar de novo, volte aqui.
                </p>
                <Button loading={pending} onClick={() => void enter()}>
                  Abrir o painel do Atende
                </Button>
                {link && (
                  <p className="m-0 text-sm">
                    O navegador não deixou abrir a aba.{' '}
                    <a href={link} target="_blank" rel="noopener noreferrer" onClick={() => setLink(null)}>
                      Abrir por aqui
                    </a>
                    , em até um minuto.
                  </p>
                )}
              </div>
            )}
          </Card>
        )}
      </OdsLoad>
    </>
  );
}
