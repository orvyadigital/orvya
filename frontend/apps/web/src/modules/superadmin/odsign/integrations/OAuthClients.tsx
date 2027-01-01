import { Badge, Card, EmptyState, Switch } from '@orvya/ui';
import { dateTime, relative } from '@/lib/format';
import { useOds, useOdsAction } from '../client';
import { OdsBadge, useOdsConfirm } from '../ui';
import { CopyValue } from './CopyValue';
import type { OAuthClient } from './types';

/** Sistemas que se conectam às contas pelo botão Conectar com ODSign, com o liga e desliga de cada um. */
export function OAuthClients({ clients }: { clients: OAuthClient[] }) {
  const { canWrite } = useOds();
  const { run, pending } = useOdsAction();
  const ask = useOdsConfirm();
  const toggle = async (c: OAuthClient) => {
    if (
      !c.active ||
      (await ask({
        title: `Desligar ${c.name}?`,
        details: [{ label: 'Contas conectadas', value: c.active_connections.toLocaleString('pt-BR') }],
        body: [
          'O aplicativo deixa de abrir a autorização, e os acessos dele param de valer em todas as contas, até você ligar de novo.',
        ],
        confirm: 'Desligar',
        danger: true,
      }))
    )
      await run('POST', `/integracoes/oauth/${c.id}/ativo`, { active: !c.active });
  };
  return (
    <section aria-label="Aplicativos conectados" className="mt-8">
      <h2 className="m-0 text-lg font-medium">Aplicativos conectados</h2>
      <p className="mt-1 mb-4 text-sm text-muted-foreground">
        Sistemas que se conectam às contas pelo botão Conectar com ODSign. O cadastro é feito no servidor do
        ODSign, com <code>php artisan oauth:client</code>, e o segredo aparece uma única vez.
      </p>
      {!clients.length && <EmptyState compact title="Nenhum aplicativo cadastrado" />}
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {clients.map((c) => (
          <Card
            key={c.id}
            title={c.name}
            meta={`${c.active_connections.toLocaleString('pt-BR')} ${c.active_connections === 1 ? 'conta conectada' : 'contas conectadas'}`}
            action={
              <>
                <OdsBadge tone={c.active ? 'success' : 'neutral'}>
                  {c.active ? 'Ligado' : 'Desligado'}
                </OdsBadge>
                {canWrite && (
                  <Switch
                    checked={c.active}
                    disabled={pending}
                    onChange={() => void toggle(c)}
                    label={
                      <span className="sr-only">{c.active ? `Desligar ${c.name}` : `Ligar ${c.name}`}</span>
                    }
                  />
                )}
              </>
            }
          >
            <div className="flex flex-col gap-4">
              <p className="m-0 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                Permissões:
                {c.scopes.map((scope) => (
                  <Badge key={scope}>{scope}</Badge>
                ))}
              </p>
              <CopyValue label="Código do aplicativo (client_id)" value={c.client_id} />
              {c.redirect_uris.map((uri, index) => (
                <CopyValue
                  key={uri}
                  label={index === 0 ? 'Endereço de retorno' : `Endereço de retorno ${index + 1}`}
                  value={uri}
                />
              ))}
              <div className="flex flex-col gap-1 border-0 border-t border-solid border-border pt-3 text-xs text-muted-foreground">
                {!c.events_url ? (
                  <p className="m-0">Sem eventos do aplicativo.</p>
                ) : (
                  <>
                    <p className="m-0 break-all">Eventos em {c.events_url}</p>
                    {c.last_event ? (
                      <p
                        className={`m-0 [overflow-wrap:anywhere] ${c.last_event.ok ? '' : 'text-destructive'}`}
                        title={dateTime(c.last_event.at)}
                      >
                        Último evento {c.last_event.event} {relative(c.last_event.at)}
                        {c.last_event.ok ? ', entregue' : `: ${c.last_event.error ?? 'sem resposta'}`}
                      </p>
                    ) : (
                      <p className="m-0">Nenhum evento enviado ainda.</p>
                    )}
                    {c.failures_24h > 0 && (
                      <p className="m-0 text-destructive">
                        {c.failures_24h.toLocaleString('pt-BR')}{' '}
                        {c.failures_24h === 1 ? 'entrega falhou' : 'entregas falharam'} nas últimas 24 h,
                        depois das 3 tentativas.
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
