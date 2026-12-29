import { Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Loading } from '@/components/Loading';
import { EmptyState, ErrorState } from '@/components/States';
import { Page } from '@/components/Surface';
import { Brand } from './ConversationBar';
import { ConversationView } from './ConversationView';
import { useSubject } from './open';
import { useAssistant } from './status';

/**
 * Conversa por cima das outras telas: uma nova (`/assistente/nova`, com o registro de origem quando há um) ou uma guardada
 * (`/assistente/[id]`). `ditar` vem do microfone do botão flutuante.
 */
export function AssistantScreen() {
  const { id, ditar } = useLocalSearchParams<{ id?: string; ditar?: string }>();
  // Um aviso tocado pode pedir outra conversa com esta tela já aberta.
  return <Conversations key={id ?? 'nova'} id={id ?? null} dictate={!!ditar} />;
}

function Conversations({ id, dictate }: { id: string | null; dictate: boolean }) {
  const assistant = useAssistant();
  const subject = useSubject();
  const [session, setSession] = useState(0);
  const startOver = useCallback(() => setSession((current) => current + 1), []);
  if (assistant.visible('copilot'))
    return (
      <ConversationView
        key={session}
        id={session ? null : id}
        subject={session ? null : subject}
        dictate={dictate && !session}
        onNew={startOver}
      />
    );
  return (
    <Page>
      <Stack.Screen options={{ title: 'Orvya IA', headerTitle: Brand, headerTitleAlign: 'center' }} />
      {assistant.loading ? (
        <Loading />
      ) : assistant.error ? (
        <ErrorState error={assistant.error} onRetry={assistant.reload} />
      ) : (
        <EmptyState
          title="O Orvya IA não está ativo neste escritório"
          description="O Orvya IA responde perguntas sobre processos, prazos, publicações e clientes. Fale com quem administra o escritório."
        />
      )}
    </Page>
  );
}
