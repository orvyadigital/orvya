import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card, Skeleton } from '@orvya/ui';
import { api } from '@/lib/api';
import { ErrorCard, useSaPerms } from '../../ui';
import { code, lastTestLabel } from './shared';
import { credentialsFooter, RemovalModal } from './tabs';

/** Aplicativo do Orvya num serviço em que cada pessoa conecta a própria conta, como a API o devolve. */
export interface PersonalApp {
  source: 'env' | 'db' | null;
  enabled: boolean;
  active: boolean;
  clientId: string | null;
  secretMasked: string | null;
  redirectUri: string;
  scopes: string[];
  lastTest: { ok: boolean; at: string; error?: string } | null;
  connections: { active: number; reconnect: number };
}
export const personalAppPath = (service: string) => `/superadmin/integrations/${service}`;

/** Painel dessas integrações (Google Drive, OneDrive, Dropbox, Box, ChatGPT e Login com Microsoft): a situação, as credenciais e a remoção. */
export function PersonalAppPanel<T extends PersonalApp>({
  service,
  name,
  env,
  rows,
  notice,
  activeLabel = 'Disponível nos escritórios',
  removal,
  editor: Editor,
}: {
  /** Fim do endereço na API e da chave da consulta. */
  service: string;
  name: string;
  /** Variável de ambiente que indica a origem. */
  env: string;
  /** Linhas próprias do serviço, depois do Client Secret. */
  rows?: (app: T) => [ReactNode, ReactNode][];
  /** Aviso enquanto não está disponível nos escritórios. */
  notice?: ReactNode;
  /** A situação quando está ligado. */
  activeLabel?: string;
  /** O que acontece ao remover. */
  removal?: string;
  /** Sem ele, as credenciais são de outra integração: aqui, só aparecem. */
  editor?: (props: { current: T; onClose: () => void }) => ReactNode;
}) {
  const perms = useSaPerms();
  const [modal, setModal] = useState<'edit' | 'remove' | null>(null);
  const q = useQuery({
    queryKey: ['sa', 'integrations', service],
    queryFn: ({ signal }) => api.get<T>(personalAppPath(service), undefined, { signal }),
  });
  if (q.isError) return <ErrorCard error={q.error} onRetry={q.refetch} />;
  if (!q.data) return <Skeleton count={6} height={22} />;
  const d = q.data;
  return (
    <>
      {!d.active && notice}
      <Card
        title="Configuração"
        rows={[
          [
            'Situação',
            d.active ? activeLabel : d.clientId ? 'Desligado' : 'Não configurado',
          ],
          ['Pessoas conectadas', d.connections.active],
          ['Precisam reconectar', d.connections.reconnect],
          ['Último teste', lastTestLabel(d.lastTest)],
          ['Origem', d.source === 'env' ? `Servidor (${env})` : d.source === 'db' ? 'Painel' : '—'],
          ['Client ID', code(d.clientId)],
          ['Client Secret', d.secretMasked ?? '—'],
          ...(rows?.(d) ?? []),
          ['URI de redirecionamento', code(d.redirectUri)],
          ['Escopos', d.scopes.join(', ')],
        ]}
        footer={credentialsFooter(d, null, perms.canWrite && !!Editor, setModal)}
      />
      {modal === 'edit' && Editor && <Editor current={d} onClose={() => setModal(null)} />}
      <RemovalModal
        open={modal === 'remove'}
        onClose={() => setModal(null)}
        path={personalAppPath(service)}
        loading={`Removendo o ${name}…`}
        success={`${name} desligado e credenciais removidas.`}
        title={`Remover o ${name}?`}
      >
        {removal}
      </RemovalModal>
    </>
  );
}
