import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button, Card, DescriptionList, Field, FormModal, Skeleton, TextInput } from '@orvya/ui';
import { api } from '@/lib/api';
import { ErrorCard, useSaPerms } from '../../ui';
import { code, lastTestLabel, useIntegrationMutation } from './shared';
import { RemovalModal } from './tabs';

interface DriveConfig {
  source: 'env' | 'db' | null;
  enabled: boolean;
  active: boolean;
  clientId: string | null;
  secretMasked: string | null;
  apiKeyMasked: string | null;
  projectNumber: string | null;
  redirectUri: string;
  javascriptOrigin: string;
  scopes: string[];
  lastTest: { ok: boolean; at: string; error?: string } | null;
  connections: { active: number; reconnect: number };
}
const PATH = '/superadmin/integrations/google-drive';

/** Integrações › Google Drive: o aplicativo do Orvya no Google Cloud, que as pessoas dos escritórios autorizam. */
export function DrivePanel() {
  const perms = useSaPerms();
  const [modal, setModal] = useState<'edit' | 'remove' | null>(null);
  const q = useQuery({
    queryKey: ['sa', 'integrations', 'google-drive'],
    queryFn: ({ signal }) => api.get<DriveConfig>(PATH, undefined, { signal }),
  });
  if (q.isError) return <ErrorCard error={q.error} onRetry={q.refetch} />;
  if (!q.data) return <Skeleton count={6} height={22} />;
  const d = q.data;
  return (
    <>
      <Card
        title="Configuração"
        rows={[
          [
            'Situação',
            d.active ? 'Disponível nos escritórios' : d.clientId ? 'Desligado' : 'Não configurado',
          ],
          ['Pessoas conectadas', d.connections.active],
          ['Precisam reconectar', d.connections.reconnect],
          ['Último teste', lastTestLabel(d.lastTest)],
          [
            'Origem',
            d.source === 'env' ? 'Servidor (GOOGLE_DRIVE_CLIENT_ID)' : d.source === 'db' ? 'Painel' : '—',
          ],
          ['Client ID', code(d.clientId)],
          ['Client Secret', d.secretMasked ?? '—'],
          ['Chave de API', d.apiKeyMasked ?? '—'],
          ['Número do projeto', code(d.projectNumber)],
          ['URI de redirecionamento', code(d.redirectUri)],
          ['Origem JavaScript', code(d.javascriptOrigin)],
          ['Escopos', d.scopes.join(', ')],
        ]}
        footer={
          perms.canWrite && d.source !== 'env' ? (
            <>
              <Button onClick={() => setModal('edit')}>Configurar</Button>
              {d.source === 'db' && (
                <Button variant="destructive" onClick={() => setModal('remove')}>
                  Remover
                </Button>
              )}
            </>
          ) : undefined
        }
      />
      {modal === 'edit' && <DriveModal current={d} onClose={() => setModal(null)} />}
      <RemovalModal
        open={modal === 'remove'}
        onClose={() => setModal(null)}
        path={PATH}
        loading="Removendo o Google Drive…"
        success="Google Drive desligado e credenciais removidas."
        title="Remover o Google Drive?"
      >
        O Google Drive deixa de aparecer nos escritórios. As contas conectadas e as pastas vinculadas voltam
        se as mesmas credenciais forem configuradas de novo.
      </RemovalModal>
    </>
  );
}

function DriveModal({ current, onClose }: { current: DriveConfig; onClose: () => void }) {
  const [clientId, setClientId] = useState(current.clientId ?? '');
  const [clientSecret, setSecret] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [projectNumber, setProject] = useState(current.projectNumber ?? '');
  const m = useIntegrationMutation(
    () =>
      api.put(PATH, {
        enabled: current.clientId ? current.enabled : true,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim() || null,
        apiKey: apiKey.trim() || null,
        projectNumber: projectNumber.trim(),
      }),
    { loading: 'Salvando o Google Drive…', success: 'Google Drive salvo.', onDone: onClose },
  );
  const idOk = /^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId.trim());
  const projectOk = /^\d{6,20}$/.test(projectNumber.trim());
  const keep = 'Deixe em branco para manter o atual.';
  return (
    <FormModal
      open
      onClose={onClose}
      title="Configurar Google Drive"
      confirmLabel="Salvar"
      loading={m.isPending}
      onConfirm={() => m.mutate()}
      disabled={
        !idOk ||
        !projectOk ||
        (!current.secretMasked && !clientSecret.trim()) ||
        (!current.apiKeyMasked && !apiKey.trim())
      }
    >
      <p className="muted m-0">
        No Google Cloud, ative a Google Drive API e a Google Picker API, crie um ID do cliente OAuth do tipo
        “Aplicativo da Web” com os endereços abaixo e uma chave de API. Restrinja a chave a este site e a
        https://docs.google.com. Escopo usado: drive.file.
      </p>
      <DescriptionList
        items={[
          ['URI de redirecionamento autorizado', <code className="break-all">{current.redirectUri}</code>],
          ['Origem JavaScript autorizada', <code className="break-all">{current.javascriptOrigin}</code>],
        ]}
      />
      <Field
        label="Client ID"
        required
        htmlFor="gd-id"
        error={clientId && !idOk ? 'O Client ID termina em .apps.googleusercontent.com.' : null}
      >
        <TextInput
          id="gd-id"
          autoComplete="off"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          invalid={!!clientId && !idOk}
        />
      </Field>
      <Field
        label="Client Secret"
        required={!current.secretMasked}
        htmlFor="gd-secret"
        hint={current.secretMasked ? keep : 'Guardado cifrado; nunca é exibido novamente.'}
      >
        <TextInput
          id="gd-secret"
          type="password"
          autoComplete="new-password"
          value={clientSecret}
          onChange={(e) => setSecret(e.target.value)}
        />
      </Field>
      <Field
        label="Chave de API"
        required={!current.apiKeyMasked}
        htmlFor="gd-key"
        hint={current.apiKeyMasked ? keep : 'Abre a janela de escolha de arquivos.'}
      >
        <TextInput
          id="gd-key"
          type="password"
          autoComplete="new-password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
        />
      </Field>
      <Field
        label="Número do projeto"
        required
        htmlFor="gd-project"
        hint="Google Cloud › IAM e administrador › Configurações."
        error={projectNumber && !projectOk ? 'O número do projeto só tem algarismos.' : null}
      >
        <TextInput
          id="gd-project"
          inputMode="numeric"
          autoComplete="off"
          value={projectNumber}
          onChange={(e) => setProject(e.target.value)}
          invalid={!!projectNumber && !projectOk}
        />
      </Field>
    </FormModal>
  );
}
