import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Banner, Button, Card, Field, FormModal, TextInput } from '@orvya/ui';
import { api } from '@/lib/api';
import { bytes, dateTime } from '@/lib/format';
import { StatusBadge, useSaPerms } from '../../ui';
import { billingPath } from '../../paths';
import {
  AsaasModal,
  GoogleModal,
  OdsignModal,
  SmtpModal,
  StorageModal,
  TenantsAccountsModal,
} from './modals';
import {
  COPY_STATUS_LABEL,
  code,
  copyActive,
  lastTestLabel,
  useIntegrationMutation,
  type IntegrationTest,
  type Integrations,
  type StorageView,
} from './shared';

type Row = [ReactNode, ReactNode];

/** Confirmação e remoção das credenciais de uma integração. */
export function RemovalModal({
  open,
  onClose,
  path,
  loading,
  success,
  title,
  confirmLabel = 'Remover',
  children,
}: {
  open: boolean;
  onClose: () => void;
  path: string;
  loading: string;
  success: string;
  title: string;
  confirmLabel?: string;
  children: ReactNode;
}) {
  const remove = useIntegrationMutation(() => api.del(path), { loading, success, onDone: onClose });
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={title}
      danger
      confirmLabel={confirmLabel}
      loading={remove.isPending}
      onConfirm={() => remove.mutate()}
    >
      <p className="m-0">{children}</p>
    </FormModal>
  );
}

/**
 * Rodapé das integrações por Client ID e Client Secret: configurar, testar e remover. É uma função, e não um
 * componente, para o `Card` enxergar quando não há ação a mostrar e dispensar o rodapé. `test` null: o teste fica fora dele.
 */
export const credentialsFooter = (
  item: Pick<Integrations['google'], 'source' | 'clientId'>,
  test: IntegrationTest | null,
  canWrite: boolean,
  onOpen: (modal: 'edit' | 'remove') => void,
) => (
  <>
    {canWrite && item.source !== 'env' && <Button onClick={() => onOpen('edit')}>Configurar</Button>}
    {test && item.clientId && (
      <Button variant="outline" loading={test.pending} onClick={() => test.run(undefined)}>
        Testar credenciais
      </Button>
    )}
    {canWrite && item.source === 'db' && (
      <Button variant="destructive" onClick={() => onOpen('remove')}>
        Remover
      </Button>
    )}
  </>
);

export function AsaasTab({ a, test }: { a: Integrations['asaas']; test: IntegrationTest }) {
  const perms = useSaPerms();
  const [modal, setModal] = useState<'edit' | 'remove' | null>(null);
  const webhook = useIntegrationMutation(() => api.post('/superadmin/integrations/asaas/webhook'), {
    loading: 'Configurando notificações de pagamento…',
    success: 'Notificações de pagamento configuradas.',
  });
  const sim = a.mode === 'SIMULATED';
  return (
    <>
      <Card
        title="Configuração"
        rows={[
          [
            'Ambiente',
            sim
              ? 'Testes com pagamentos fictícios'
              : a.mode === 'DISCONNECTED'
                ? 'Desconectado'
                : a.mode === 'SANDBOX'
                  ? 'Testes do Asaas'
                  : 'Produção',
          ],
          ['Chave', a.source === 'env' ? 'Definida no servidor (ASAAS_API_KEY)' : (a.keyMasked ?? '—')],
          ['Endereço do provedor', a.baseUrl ?? '—'],
          ['Endereço das notificações', code(a.webhookUrl)],
          ['Código das notificações', a.webhookId ?? '—'],
          ['Token das notificações', a.tokenConfigured ? 'Configurado' : 'Não configurado'],
          ['Última notificação', a.lastEventAt ? dateTime(a.lastEventAt) : '—'],
          [
            'Notificações com falha (24h)',
            <span key="f" className={a.failed24h ? 'text-destructive' : undefined}>
              {a.failed24h}
            </span>,
          ],
        ]}
        footer={
          <>
            {perms.canBilling && a.source !== 'env' && (
              <Button onClick={() => setModal('edit')}>Configurar</Button>
            )}
            {!sim && a.mode !== 'DISCONNECTED' && (
              <Button variant="outline" loading={test.pending} onClick={() => test.run(undefined)}>
                Testar conexão
              </Button>
            )}
            {!sim && a.mode !== 'DISCONNECTED' && perms.canBilling && (
              <Button variant="outline" loading={webhook.isPending} onClick={() => webhook.mutate()}>
                {a.status === 'INCOMPLETE' ? 'Concluir configuração' : 'Atualizar notificações'}
              </Button>
            )}
            {perms.canBillingRead && (
              <Button variant="outline" asChild>
                <Link to={billingPath('reconciliation', { section: 'webhooks' })} className="no-underline">
                  Ver notificações recebidas
                </Link>
              </Button>
            )}
            {!sim && perms.canBilling && a.source === 'db' && (
              <Button variant="destructive" onClick={() => setModal('remove')}>
                Remover chave
              </Button>
            )}
          </>
        }
      >
        {a.mode === 'DISCONNECTED' && (
          <Banner tone="warning" title="Cobrança não configurada">
            Novas emissões estão indisponíveis até a reconexão. O histórico financeiro e os vínculos
            anteriores estão preservados.
          </Banner>
        )}
        {a.status === 'INCOMPLETE' && (
          <Banner tone="warning" title="Notificações de pagamento pendentes">
            {a.webhookError ?? 'A chave está válida, mas falta concluir as notificações automáticas.'}
          </Banner>
        )}
        {sim && (
          <Banner tone="warning" title="Cobranças em modo de testes">
            Configure uma chave para emitir cobranças reais. Neste modo, os pagamentos são fictícios.
          </Banner>
        )}
      </Card>
      {modal === 'edit' && <AsaasModal current={a} onClose={() => setModal(null)} />}
      <RemovalModal
        open={modal === 'remove'}
        onClose={() => setModal(null)}
        path="/superadmin/integrations/asaas"
        loading="Removendo chave Asaas…"
        success="Chave removida. Novas emissões dependem da reconexão."
        title="Remover chave Asaas da plataforma?"
      >
        Novas emissões ficam indisponíveis até a reconexão. Assinaturas, cobranças anteriores e notificações
        já configuradas são preservadas.
      </RemovalModal>
    </>
  );
}

export function AccountsTab({ d }: { d: Integrations }) {
  const [provider, setProvider] = useState<'ASAAS' | 'EFI' | null>(null);
  const asaas = d.asaasTenants;
  const efi = d.efiTenants;
  return (
    <>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card
          title="Asaas (escritórios)"
          rows={[
            ['Contas credenciadas', asaas.accounts],
            [
              'Com erro nas notificações',
              <span key="e" className={asaas.withError ? 'text-destructive' : undefined}>
                {asaas.withError}
              </span>,
            ],
            ['Última notificação', asaas.lastEventAt ? dateTime(asaas.lastEventAt) : '—'],
          ]}
          footer={
            <Button variant="outline" onClick={() => setProvider('ASAAS')}>
              Ver contas
            </Button>
          }
        />
        {efi && (
          <Card
            title="Efí Bank (escritórios)"
            rows={[
              ['Contas credenciadas', efi.accounts],
              [
                'Com erro na integração',
                <span key="e" className={efi.withError ? 'text-destructive' : undefined}>
                  {efi.withError}
                </span>,
              ],
              ['Última notificação', efi.lastEventAt ? dateTime(efi.lastEventAt) : '—'],
              ['Com certificado (saldo e extrato)', efi.certificates ?? 0],
              [
                'Certificado vencendo em 30 dias',
                efi.certificatesExpiring ? (
                  <Badge key="c" tone="warning">
                    {efi.certificatesExpiring} precisam de renovação
                  </Badge>
                ) : (
                  'Nenhum'
                ),
              ],
            ]}
            footer={
              <Button variant="outline" onClick={() => setProvider('EFI')}>
                Ver contas
              </Button>
            }
          />
        )}
      </div>
      {provider && <TenantsAccountsModal provider={provider} onClose={() => setProvider(null)} />}
    </>
  );
}

export function EmailTab({
  smtp,
  test,
  defaultRecipient,
}: {
  smtp: Integrations['smtp'];
  test: IntegrationTest;
  defaultRecipient: string;
}) {
  const perms = useSaPerms();
  const [modal, setModal] = useState<'edit' | 'test' | null>(null);
  const [to, setTo] = useState(defaultRecipient);
  return (
    <>
      <Card
        title="SMTP (reserva)"
        rows={[
          ['Remetente', smtp.fromEmail ? `${smtp.fromName ?? ''} <${smtp.fromEmail}>`.trim() : '—'],
          ['Servidor de envio', smtp.host ? `${smtp.host}:${smtp.port ?? ''}` : '—'],
          ['Segurança', smtp.security ?? '—'],
          ['Usuário', smtp.user ?? '—'],
          ['Senha', smtp.passwordSet ? 'Configurada' : 'Não configurada'],
          ['Origem', smtp.source === 'env' ? 'Servidor (SMTP_HOST)' : smtp.configured ? 'Painel' : '—'],
        ]}
        footer={
          <>
            {perms.canWrite && smtp.source !== 'env' && (
              <Button onClick={() => setModal('edit')}>Configurar</Button>
            )}
            {perms.canWrite && smtp.configured && (
              <Button variant="outline" onClick={() => setModal('test')}>
                Enviar teste
              </Button>
            )}
          </>
        }
      >
        {!smtp.configured && (
          <Banner tone="warning" title="E-mail não configurado">
            Convites e redefinições de senha não podem ser enviados até a configuração.
          </Banner>
        )}
      </Card>
      {modal === 'edit' && <SmtpModal current={smtp} onClose={() => setModal(null)} />}
      <FormModal
        open={modal === 'test'}
        onClose={() => setModal(null)}
        title="Enviar e-mail de teste"
        confirmLabel="Enviar"
        loading={test.pending}
        onConfirm={() =>
          test.run(
            { to },
            {
              onSuccess: (r) => {
                if (r.ok) setModal(null);
              },
            },
          )
        }
        disabled={!to}
      >
        <Field label="Destinatário" required htmlFor="smtp-to">
          <TextInput id="smtp-to" type="email" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </FormModal>
    </>
  );
}

export function StorageTab({
  storage,
  test,
  onCopy,
  copying,
}: {
  storage: StorageView;
  test: IntegrationTest;
  /** `previous`: do bucket anterior; sem ele, do MinIO da instalação. */
  onCopy: (previous: boolean) => void;
  copying: boolean;
}) {
  const perms = useSaPerms();
  const [modal, setModal] = useState<'edit' | 'remove' | null>(null);
  const canEdit = perms.canWrite && perms.canOperations;
  const external = storage.source === 'db';
  const copy = storage.copy;
  return (
    <>
      <Card
        title="Configuração"
        rows={[
          [
            'Onde os arquivos ficam',
            storage.provider === 'S3' ? 'Amazon S3' : 'Servidor da instalação (MinIO)',
          ],
          ['Uso total', bytes(Number(storage.usedBytes))],
          ['Endereço do serviço', storage.endpoint ?? `Amazon S3 (${storage.region})`],
          ['Região', storage.region],
          ['Bucket', storage.bucket],
          ...(external
            ? ([
                ['Access Key ID', code(storage.accessKeyId)],
                ['Secret Access Key', storage.secretMasked ?? '—'],
              ] as Row[])
            : []),
          ...(copy
            ? [
                [
                  copy.from ? `Cópia de ${copy.from}` : 'Cópia do MinIO',
                  <span key="c" className="inline-flex flex-wrap items-center justify-end gap-2">
                    <StatusBadge status={copy.status} kind="generic" label={COPY_STATUS_LABEL[copy.status]} />
                    <span>
                      {copy.copied} copiados, {copy.skipped} já existentes
                      {copy.failed ? (
                        <span className="text-destructive">, {copy.failed} com falha</span>
                      ) : null}
                      {copy.finishedAt ? ` · ${dateTime(copy.finishedAt)}` : null}
                    </span>
                  </span>,
                ] as Row,
              ]
            : []),
        ]}
        footer={
          <>
            {canEdit && (
              <Button onClick={() => setModal('edit')}>
                {external ? 'Alterar Amazon S3' : 'Conectar Amazon S3'}
              </Button>
            )}
            {perms.canWrite && (
              <Button variant="outline" loading={test.pending} onClick={() => test.run(undefined)}>
                Testar
              </Button>
            )}
            {canEdit && external && storage.previousBucket && (
              <Button
                variant="outline"
                loading={copying}
                disabled={copyActive(copy)}
                onClick={() => onCopy(true)}
              >
                Copiar arquivos de {storage.previousBucket}
              </Button>
            )}
            {canEdit && external && (
              <Button
                variant="outline"
                loading={copying}
                disabled={copyActive(copy)}
                onClick={() => onCopy(false)}
              >
                Copiar arquivos do MinIO
              </Button>
            )}
            {canEdit && external && (
              <Button variant="destructive" onClick={() => setModal('remove')}>
                Voltar ao MinIO
              </Button>
            )}
          </>
        }
      >
        {!!copy?.errors?.length && (
          <Banner tone="danger" title="Arquivos que não foram copiados">
            <pre className="m-0 whitespace-pre-wrap text-xs">{copy.errors.slice(0, 5).join('\n')}</pre>
          </Banner>
        )}
      </Card>
      {modal === 'edit' && <StorageModal current={storage} onClose={() => setModal(null)} />}
      <RemovalModal
        open={modal === 'remove'}
        onClose={() => setModal(null)}
        path="/superadmin/integrations/storage"
        loading="Voltando ao MinIO da instalação…"
        success="Armazenamento de volta ao MinIO da instalação."
        title="Voltar ao MinIO da instalação?"
        confirmLabel="Voltar ao MinIO"
      >
        Novos arquivos voltam a ser gravados no MinIO. Os arquivos enviados enquanto o Amazon S3 estava
        conectado continuam só{' '}
        {storage.previousBucket
          ? `nos buckets ${storage.previousBucket} e ${storage.bucket}`
          : `no bucket ${storage.bucket}`}{' '}
        e deixam de abrir até serem copiados de volta.
      </RemovalModal>
    </>
  );
}

export function GoogleTab({ google, test }: { google: Integrations['google']; test: IntegrationTest }) {
  const perms = useSaPerms();
  const [modal, setModal] = useState<'edit' | 'remove' | null>(null);
  return (
    <>
      <Card
        title="Configuração"
        rows={[
          [
            'Situação',
            google.active ? 'Ativa na tela de login' : google.clientId ? 'Desligada' : 'Não configurada',
          ],
          ['Último teste', lastTestLabel(google.lastTest)],
          [
            'Origem',
            google.source === 'env' ? 'Servidor (GOOGLE_CLIENT_ID)' : google.clientId ? 'Painel' : '—',
          ],
          ['Client ID', code(google.clientId)],
          ['Client Secret', google.secretMasked ?? '—'],
          ['URI de redirecionamento', code(google.redirectUri)],
          ['Origem JavaScript', code(google.javascriptOrigin)],
          ['Escopos', google.scopes.join(', ')],
        ]}
        footer={credentialsFooter(google, test, perms.canWrite, setModal)}
      />
      {modal === 'edit' && <GoogleModal current={google} onClose={() => setModal(null)} />}
      <RemovalModal
        open={modal === 'remove'}
        onClose={() => setModal(null)}
        path="/superadmin/integrations/google"
        loading="Removendo Login com Google…"
        success="Login com Google desativado e credenciais removidas."
        title="Remover Login com Google?"
      >
        O botão "Entrar com Google" deixa de aparecer. As contas Google já conectadas continuam registradas e
        voltam a funcionar se as credenciais forem configuradas de novo.
      </RemovalModal>
    </>
  );
}

/** Aplicativo Orvya no ODSign ("Conectar com ODSign" dos escritórios): credenciais, endereços e a situação dos eventos. */
export function OdsignTab({ odsign, test }: { odsign: Integrations['odsign']; test: IntegrationTest }) {
  const perms = useSaPerms();
  const [modal, setModal] = useState<'edit' | 'remove' | null>(null);
  return (
    <>
      <Card
        title="Configuração"
        rows={[
          [
            'Situação',
            odsign.active
              ? 'Ativa: os escritórios conectam pelo botão Conectar com ODSign'
              : odsign.clientId
                ? 'Confira as credenciais'
                : 'Não configurada',
          ],
          ['Último teste', lastTestLabel(odsign.lastTest)],
          [
            'Origem',
            odsign.source === 'env' ? 'Servidor (ODSIGN_OAUTH_CLIENT_ID)' : odsign.clientId ? 'Painel' : '—',
          ],
          ['Client ID', code(odsign.clientId)],
          ['Client Secret', odsign.secretMasked ?? '—'],
          [
            'Segredo dos eventos',
            odsign.eventsSecretMasked ?? 'Não configurado: os eventos em tempo real são recusados',
          ],
          ['Endereço de retorno', code(odsign.redirectUri)],
          ['URL dos eventos', code(odsign.eventsUrl)],
          ['Escopos', odsign.scopes.join(', ')],
        ]}
        footer={credentialsFooter(odsign, test, perms.canWrite, setModal)}
      />
      <Card
        title="Escritórios e eventos"
        rows={[
          ['Escritórios conectados', String(odsign.connections.active)],
          ['Para reconectar', String(odsign.connections.reconnect)],
          [
            'Último evento recebido',
            odsign.events.lastReceivedAt ? dateTime(odsign.events.lastReceivedAt) : 'Nenhum ainda',
          ],
          ['Eventos com falha (24 h)', String(odsign.events.failed24h)],
        ]}
      />
      {modal === 'edit' && <OdsignModal current={odsign} onClose={() => setModal(null)} />}
      <RemovalModal
        open={modal === 'remove'}
        onClose={() => setModal(null)}
        path="/superadmin/integrations/odsign"
        loading="Removendo o aplicativo do ODSign…"
        success="Credenciais do ODSign removidas: o botão Conectar com ODSign fica indisponível."
        title="Remover o aplicativo do ODSign?"
      >
        O botão Conectar com ODSign fica indisponível e as conexões dos escritórios param de renovar até as
        credenciais voltarem. Os envelopes espelhados continuam no Orvya.
      </RemovalModal>
    </>
  );
}
