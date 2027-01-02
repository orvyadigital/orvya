import type { ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { Card, PageHeader, Skeleton } from '@orvya/ui';
import { ErrorCard, useSaPerms } from '../ui';
import { OdsConfirmProvider, OdsKeyForm, OdsProvider, OdsSignIn, useOdsConnection } from './client';

/**
 * O que só abre com o painel ligado ao ODSign e a pessoa com a conta dela. Antes disso, no lugar do conteúdo, o cartão para
 * ligar ou para entrar; `title` é o da página que já não traz um.
 */
export function OdsGate({ title, children }: { title?: string; children: ReactNode }) {
  const q = useOdsConnection();
  const { canPlatform, canWrite } = useSaPerms();
  // Só sem dados: a situação é relida depois de cada ação, e uma falha não pode derrubar a página aberta.
  if (q.isError && !q.data) return <ErrorCard error={q.error} onRetry={q.refetch} />;
  if (!q.data) return <Skeleton height={96} count={3} />;
  if (q.data.state === 'on')
    return (
      <OdsProvider connection={q.data}>
        <OdsConfirmProvider>
          <div data-app="odsign" className="contents">
            {children}
          </div>
        </OdsConfirmProvider>
      </OdsProvider>
    );
  if (q.data.state === 'error')
    return <ErrorCard error={new Error(q.data.message ?? '')} onRetry={q.refetch} />;
  return (
    <>
      {title && <PageHeader title={title} />}
      {q.data.state === 'sign-in' ? (
        <Card title="Entre com a sua conta do ODSign">
          <OdsSignIn
            url={q.data.url}
            message={
              q.data.message ??
              'É a sua conta da equipe do ODSign. O que você fizer por aqui fica registrado lá em seu nome.'
            }
          />
        </Card>
      ) : (
        <Card title="Ligar o ODSign">
          {canPlatform && canWrite ? (
            <>
              <p className="mt-0 text-sm text-muted-foreground">
                Gere a chave no servidor do ODSign e cole aqui. Ela fica guardada cifrada.
              </p>
              <OdsKeyForm />
            </>
          ) : (
            <p className="m-0 text-sm text-muted-foreground">
              O ODSign ainda não está ligado a este painel. Peça a quem cuida da Plataforma.
            </p>
          )}
        </Card>
      )}
    </>
  );
}

/** Moldura das páginas do ODSign. */
export default function OdsignArea() {
  return (
    <OdsGate title="ODSign">
      <Outlet />
    </OdsGate>
  );
}
