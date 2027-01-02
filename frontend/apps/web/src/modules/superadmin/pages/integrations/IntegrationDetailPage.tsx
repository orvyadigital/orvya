import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BackLink, Badge, Button, PageHeader, Skeleton, Switch, useToast } from '@orvya/ui';
import NotFoundPage from '@/pages/NotFoundPage';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { relative } from '@/lib/format';
import { StaleNotice } from '../../components/shared';
import { ErrorCard, useOperationToast, useSaPerms, type OperationTracking } from '../../ui';
import { integrationPath } from '../../paths';
import {
  copyActive,
  useConnectionTest,
  useIntegrationsOverview,
  useIntegrationTest,
  useIntegrationToggle,
  type Integrations,
} from './shared';
import { AccountsTab, AsaasTab, EmailTab, GoogleTab, OdsignTab, StorageTab } from './tabs';
import { MailOutbox } from './MailOutbox';
import { EmailIntegration } from './EmailPanels';
import { STATE_TONE, type IntegrationKey } from './types';
import { AdsConversionsPanel } from './AdsConversionsPanel';
import { FabricaCalculosPanel } from './FabricaCalculosPanel';
import { WhatsAppPanel } from './WhatsAppPanel';
import { ChatgptPanel } from './ChatgptPanel';
import { BoxPanel, DropboxPanel } from './CloudAppPanels';
import { DrivePanel } from './DrivePanel';
import { MicrosoftPanel } from './MicrosoftPanel';
import { OneDrivePanel } from './OneDrivePanel';

function LegacyIntegration({ k }: { k: IntegrationKey }) {
  const me = useMe();
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['sa', 'integrations', 'aggregate'],
    queryFn: ({ signal }) => api.get<Integrations>('/superadmin/integrations', undefined, { signal }),
    refetchInterval: (query) => (copyActive(query.state.data?.storage.copy ?? null) ? 3000 : false),
  });
  const asaasTest = useIntegrationTest('/superadmin/integrations/asaas/test');
  const storageTest = useIntegrationTest('/superadmin/integrations/storage/test');
  const smtpTest = useIntegrationTest('/superadmin/integrations/smtp/test', 'Enviando e-mail de teste…');
  const googleTest = useIntegrationTest('/superadmin/integrations/google/test');
  const odsignTest = useIntegrationTest('/superadmin/integrations/odsign/test');
  const whatsappTest = useIntegrationTest('/superadmin/integrations/whatsapp/test');
  const [copyTracking, setCopyTracking] = useState<OperationTracking | null>(null);
  const storageCopy = useMutation({
    mutationFn: (previous: boolean) => api.post('/superadmin/integrations/storage/copy', { previous }),
    onMutate: () => toast.loading('Enviando cópia dos arquivos…'),
    onSuccess: (_r, _v, id) => {
      setCopyTracking({ key: q.data?.storage.copy?.queuedAt ?? '', toastId: id });
      toast.loading('Copiando arquivos…', { id });
      void qc.invalidateQueries({ queryKey: ['sa', 'integrations'] });
    },
    onError: (e, _v, id) => toast.error(errorMessage(e), { id }),
  });
  const copy = q.data?.storage.copy ?? null;
  useOperationToast(copyTracking, copy && copy.queuedAt !== copyTracking?.key ? copy : undefined, {
    describe: (current) => {
      if (copyActive(current))
        return {
          running:
            current.status === 'RUNNING'
              ? `Copiando arquivos… ${current.copied + current.skipped} processados`
              : 'Copiando arquivos…',
        };
      if (current.status === 'DONE')
        return {
          tone: 'success',
          message: `Cópia concluída: ${current.copied} copiados, ${current.skipped} já existentes.`,
        };
      if (current.status === 'DONE_WITH_ERRORS')
        return {
          tone: 'warning',
          message: `Cópia concluída com falhas: ${current.copied} copiados, ${current.failed} com falha.`,
        };
      return {
        tone: 'error',
        message: 'Não foi possível copiar os arquivos. Confira os detalhes no cartão de armazenamento.',
      };
    },
    whenLeaving: 'Cópia dos arquivos em andamento. Acompanhe na integração de armazenamento.',
    onSettled: () => setCopyTracking(null),
  });
  // Só sem dados: uma releitura que falha não pode fechar a janela que a pessoa está preenchendo.
  if (q.isError && !q.data) return <ErrorCard error={q.error} onRetry={q.refetch} />;
  const d = q.data;
  if (!d) return <Skeleton count={6} height={22} />;
  return (
    <div className="space-y-6">
      {q.isError && <StaleNotice what="a configuração" onRetry={() => void q.refetch()} />}
      {k === 'asaas' && <AsaasTab a={d.asaas} test={asaasTest} />}
      {k === 'office-charges' && <AccountsTab d={d} />}
      {k === 'smtp' && (
        <EmailIntegration
          defaultRecipient={me.user.email}
          smtp={<EmailTab smtp={d.smtp} test={smtpTest} defaultRecipient={me.user.email} />}
          sent={<MailOutbox />}
        />
      )}
      {k === 'storage' && (
        <StorageTab
          storage={d.storage}
          test={storageTest}
          copying={storageCopy.isPending}
          onCopy={(previous) => storageCopy.mutate(previous)}
        />
      )}
      {k === 'google' && <GoogleTab google={d.google} test={googleTest} />}
      {k === 'odsign' && <OdsignTab odsign={d.odsign} test={odsignTest} />}
      {k === 'whatsapp' && d.whatsapp && <WhatsAppPanel view={d.whatsapp} test={whatsappTest} />}
    </div>
  );
}

/**
 * Detalhe de uma integração: situação, fonte efetiva e último teste no cabeçalho; ligar/desligar e testar quando a
 * integração permite; a configuração e o que pede ação logo abaixo, na largura toda.
 */
export default function IntegrationDetailPage({ section }: { section?: 'ads-conversions' }) {
  const { key = '' } = useParams();
  const perms = useSaPerms();
  const q = useIntegrationsOverview();
  const test = useConnectionTest();
  const toggle = useIntegrationToggle();
  const back =
    section === 'ads-conversions' ? (
      perms.canClients && <BackLink to="/superadmin/acquisition" label="Aquisição" />
    ) : (
      <BackLink to={integrationPath()} label="Integrações" />
    );
  if (q.isError && !q.data)
    return (
      <>
        {back}
        <ErrorCard error={q.error} onRetry={q.refetch} />
      </>
    );
  if (!q.data)
    return (
      <>
        {back}
        <Skeleton height={120} />
      </>
    );
  const item = q.data.items.find((i) => i.key === (section ?? key));
  if (!item) return <NotFoundPage />;
  const k = item.key;
  return (
    <>
      <PageHeader
        back={back}
        summary
        title={item.name}
        badges={
          <Badge status tone={STATE_TONE[item.state]}>
            {item.stateLabel}
          </Badge>
        }
        subtitle={`${item.description} Fonte: ${item.sourceLabel}${item.lastTest ? ` · último teste ${relative(item.lastTest.at)} (${item.lastTest.ok ? 'aprovado' : 'falhou'})` : ''}.`}
        alert={
          item.lastTest && !item.lastTest.ok
            ? (item.lastTest.error ?? 'O último teste não passou.')
            : item.state === 'error'
              ? (item.detail ?? undefined)
              : undefined
        }
        actions={
          <>
            {item.toggle && perms.canWrite && (
              <Switch
                checked={item.toggle.enabled}
                disabled={toggle.isPending}
                label="Ativa no painel"
                onChange={(enabled) => toggle.mutate({ key: k, enabled })}
              />
            )}
            {item.testable &&
              perms.canWrite &&
              !['asaas', 'smtp', 'storage', 'google', 'odsign', 'whatsapp'].includes(k) && (
                <Button variant="outline" loading={test.isPending} onClick={() => test.mutate(k)}>
                  Testar conexão
                </Button>
              )}
          </>
        }
      />
      {q.isError && <StaleNotice what="a situação da integração" onRetry={() => void q.refetch()} />}
      {['asaas', 'office-charges', 'smtp', 'storage', 'google', 'odsign', 'whatsapp'].includes(k) && (
        <LegacyIntegration k={k} />
      )}
      {k === 'ads-conversions' && <AdsConversionsPanel />}
      {k === 'fabrica-calculos' && <FabricaCalculosPanel />}
      {k === 'microsoft' && <MicrosoftPanel />}
      {k === 'google-drive' && <DrivePanel />}
      {k === 'onedrive' && <OneDrivePanel />}
      {k === 'dropbox' && <DropboxPanel />}
      {k === 'box' && <BoxPanel />}
      {k === 'chatgpt' && <ChatgptPanel />}
    </>
  );
}
