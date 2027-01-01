import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Banner, Button, Card, Field, PageHeader, Switch, TextInput, useDraftGuard } from '@orvya/ui';
import { dateTime } from '@/lib/format';
import { useOds } from '../client';
import { odsPath } from '../paths';
import { OdsBadge, SaveBar } from '../ui';
import { NO_SECRETS, type IntegrationItem } from './catalog';
import { CopyValue } from './CopyValue';
import { CredentialInputs, credentialFields } from './fields';
import { NotesAfter, NotesBefore } from './IntegrationNotes';
import { SealPanel } from './SealPanel';
import type { IntegrationsProps } from './types';
import { useIntegrationActions } from './useIntegrationActions';
import { useOdsDraft } from './useOdsDraft';

const TSA_POLL_MS = 2000;
const on = (value: unknown) => [true, 1, '1', 'true'].includes(value as string | number | boolean);

/** Página de uma integração: credenciais, instruções, teste, liga e desliga e, no selo, o certificado. */
export function IntegrationDetail({
  item: x,
  p,
  refetch,
}: {
  item: IntegrationItem;
  p: IntegrationsProps;
  refetch: () => Promise<unknown>;
}) {
  const { canWrite } = useOds();
  const { type, name, i } = x;
  const fallback = !!p.envFallback[type];
  const tsa = p.tsa[type] ?? null;
  const seal = type === 'icp_seal';
  const draft = useOdsDraft(i.credentials);
  const { pending, errors, clearError, save, test, toggle } = useIntegrationActions(p.envFallback, refetch);
  const [testTo, setTestTo] = useState('');
  // Começa no receptor de teste do próprio ODSign; com o endereço de um cliente, testa o dele.
  const [testUrl, setTestUrl] = useState(p.webhookTestUrl);
  useDraftGuard(draft.dirty, pending);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    top.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  // O teste do carimbo vai para a fila: relê até o resultado chegar.
  const waiting = !!tsa?.test_pending;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void refetch(), TSA_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, refetch]);

  const fields = credentialFields(type, p);
  const editable = fields.length > 0 || seal;
  const submit = async () => {
    if (await save(type, i.active, draft.changed)) draft.reset();
  };
  const flip = async () => {
    // Desligar não salva o que está digitado: o rascunho continua na tela.
    if ((await toggle(x, draft.changed)) && !i.active) draft.reset();
  };
  const activeHelp = i.active
    ? tsa || seal || NO_SECRETS.includes(type)
      ? null
      : 'Vale o que está nesta tela, no lugar da configuração do servidor.'
    : tsa || seal
      ? null
      : fallback
        ? 'Desligada: o ODSign usa a configuração do servidor.'
        : 'Desligada: não há configuração no servidor.';

  return (
    <div ref={top} className="scroll-mt-48 lg:scroll-mt-10">
      <PageHeader
        back={<Link to={odsPath.integrations()}>Integrações</Link>}
        title={x.title}
        subtitle={x.description}
        media={
          <span
            aria-hidden
            className="grid size-11 shrink-0 place-items-center rounded-lg border border-solid border-border text-primary"
          >
            {x.icon}
          </span>
        }
        badges={<OdsBadge tone={x.situation.tone}>{x.situation.label}</OdsBadge>}
        actions={
          <Switch
            checked={i.active}
            disabled={!canWrite || pending}
            onChange={() => void flip()}
            label={i.active ? 'Ligada' : 'Desligada'}
          />
        }
      />
      {activeHelp && <p className="-mt-3 mb-5 text-sm text-muted-foreground">{activeHelp}</p>}
      <div className="grid items-start gap-5 xl:grid-cols-3">
        <Card
          wrapperClassName="xl:col-span-2"
          title={NO_SECRETS.includes(type) ? 'Configuração' : 'Credenciais'}
          footer={
            editable && canWrite ? (
              <div className="ml-auto">
                <SaveBar
                  dirty={draft.dirty}
                  loading={pending}
                  onSave={() => void submit()}
                  onReset={draft.reset}
                />
              </div>
            ) : undefined
          }
        >
          <form
            className="flex flex-col gap-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (canWrite && draft.dirty && !pending) void submit();
            }}
          >
            <NotesBefore type={type} name={name} />
            <CredentialInputs
              fields={fields}
              saved={i.credentials}
              values={draft.values}
              changed={draft.changed}
              errors={errors}
              disabled={!canWrite}
              onChange={(key, value) => {
                clearError(`credentials.${key}`);
                draft.set({ [key]: value });
              }}
              onKeep={(key) => {
                clearError(`credentials.${key}`);
                draft.unset(key);
              }}
            />
            {seal && (
              <div className="flex flex-col gap-1">
                <Switch
                  checked={on(draft.values.icp_brand)}
                  disabled={!canWrite}
                  // O valor que nunca foi salvo conta como desligado.
                  onChange={(value) =>
                    value === on(i.credentials.icp_brand)
                      ? draft.unset('icp_brand')
                      : draft.set({ icp_brand: value })
                  }
                  label="Mostrar a marca ICP-Brasil nos PDFs assinados com o certificado"
                />
                <p className="m-0 text-sm text-muted-foreground">
                  No bloco de validade da trilha. Ligue só com a autorização expressa do ITI (Resolução CG
                  ICP-Brasil nº 82/2010, art. 4º, § 2º).
                </p>
              </div>
            )}
            <NotesAfter type={type} name={name} p={p} />
            {!NO_SECRETS.includes(type) && (
              <p className="m-0 text-xs text-muted-foreground">
                Os segredos ficam cifrados, e a tela mostra no máximo os 4 últimos caracteres.
              </p>
            )}
            {/* Sem ele, Enter num campo não envia: o Salvar visível fica fora do envio. */}
            <button type="submit" hidden />
          </form>
        </Card>
        <div className="flex min-w-0 flex-col gap-5">
          <Card title="Saúde da conexão">
            <div className="flex flex-col gap-4">
              <div>
                <OdsBadge tone={x.situation.tone}>{x.situation.label}</OdsBadge>
                <p className="m-0 mt-1.5 text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  {x.situation.detail}
                </p>
                <p className="m-0 mt-1 text-xs text-muted-foreground">
                  {i.last_tested_at ? `Último teste em ${dateTime(i.last_tested_at)}` : 'Ainda sem teste'}
                </p>
              </div>
              {canWrite && type === 'mail' && (
                <Field
                  label="Enviar teste para"
                  error={errors.to}
                  hint="Vazio, vai para o seu e-mail no ODSign."
                >
                  <TextInput type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
                </Field>
              )}
              {canWrite && type === 'webhooks' && (
                <Field
                  label="Endereço para teste"
                  error={errors.url}
                  hint={
                    testUrl === p.webhookTestUrl
                      ? 'Receptor de teste do ODSign: confere a assinatura e responde. Aprovado, o teste deixa a integração ligada.'
                      : 'Envia um evento de teste para este endereço. Aprovado, o teste deixa a integração ligada.'
                  }
                >
                  <TextInput type="url" value={testUrl} onChange={(e) => setTestUrl(e.target.value)} />
                </Field>
              )}
              {canWrite && type === 'webhooks' && testUrl !== p.webhookTestUrl && (
                <div>
                  <Button size="sm" variant="ghost" onClick={() => setTestUrl(p.webhookTestUrl)}>
                    Usar o receptor de teste do ODSign
                  </Button>
                </div>
              )}
              {waiting ? (
                <Banner tone="progress">Teste na fila. O resultado aparece aqui em instantes.</Banner>
              ) : (
                i.last_test_ok &&
                tsa?.test_result && (
                  <p className="m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                    {tsa.test_result}
                  </p>
                )
              )}
              {canWrite && (
                <div>
                  <Button
                    variant="outline"
                    loading={pending || waiting}
                    disabled={draft.dirty}
                    onClick={() => void test(type, { to: testTo, url: testUrl })}
                  >
                    {seal ? 'Testar selo' : tsa ? 'Testar carimbo' : 'Testar conexão'}
                  </Button>
                </div>
              )}
              {canWrite && draft.dirty && (
                <p className="m-0 text-xs text-muted-foreground">
                  Salve antes de testar: o teste usa o que está salvo.
                </p>
              )}
              {seal && (
                <p className="m-0 text-xs text-muted-foreground">
                  Sela um PDF de exemplo com o certificado ativo e verifica o resultado, com a cadeia e a
                  lista de revogação conferidas na hora.
                </p>
              )}
            </div>
          </Card>
          {type === 'asaas' && (
            <Card title="Webhook do Asaas">
              <p className="mt-0 text-sm text-muted-foreground">
                Cole este endereço no painel do Asaas, com o mesmo token configurado ao lado.
              </p>
              <CopyValue label="Endereço" value={p.webhookUrl} />
            </Card>
          )}
          {(tsa || seal) && (
            <Card title="Como funciona">
              <ul className="m-0 flex flex-col gap-1.5 pl-4 text-sm text-muted-foreground">
                <li>
                  {type === 'digicert'
                    ? 'Vale para todas as contas e atende também os carimbos que já esperavam a FreeTSA (os emitidos não mudam).'
                    : 'Vale para todas as contas, nos envelopes concluídos a partir de quando for ligada (os anteriores não mudam).'}
                </li>
                <li>
                  Carimbo e selo são independentes: um pode sair com o outro pendente, e cada falha mostra o
                  próprio motivo na página do envelope, com Reprocessar.
                </li>
                <li>
                  {seal
                    ? 'Trocar ou remover o certificado só afeta selagens novas.'
                    : 'O carimbo, o contrato e o comprovante ficam no pacote ZIP do envelope, com o comando de verificação.'}
                </li>
              </ul>
            </Card>
          )}
        </div>
      </div>
      {seal && (
        <div className="mt-5">
          <SealPanel seal={p.seal} refetch={refetch} />
        </div>
      )}
      {!canWrite && (
        <p className="mt-4 mb-0">
          <Badge>Seu acesso é só para consulta</Badge>
        </p>
      )}
    </div>
  );
}
