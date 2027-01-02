import { onlineManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';
import { useToast } from '@/components/Toast';
import { isNotFound, isStale } from '@/lib/errors';
import { haptics } from '@/lib/haptics';
import { useRefreshAreas } from '@/lib/refresh';
import { session } from '@/lib/session';
import { conversationServer, KEYS } from './api';
import { onDevice } from './attachments';
import { areasOf } from './changes';
import { LiveConversation } from './conversation';
import { isAnswering, type Question } from './conversationState';
import { EMPTY, putBack, returnQuestion, useDraft } from './draft';
import { assistantError, NO_ANSWER, stoppedText } from './errors';
import { pendingOf } from './message';
import { pageOf, type Subject } from './open';
import { STATUS_KEY } from './status';
import type { Conversation, Message } from './types';

/** Intervalo entre as leituras de uma resposta em curso no servidor. */
const POLL_MS = 1500;
/** Fora do app por menos que isto, o iPhone mantém a ligação. */
const AWAY_MS = 5000;

/** O que contar a quem usa o VoiceOver quando uma resposta termina. */
function endingOf(last: Message | undefined): string {
  if (last?.status === 'STOPPED') return stoppedText(last.error);
  return last?.status === 'FAILED' ? (last.failure ?? NO_ANSWER) : 'Resposta do Orvya IA pronta.';
}

/** Uma conversa na tela: as mensagens, a caixa e tudo o que dá para fazer com elas. */
export function useConversation(initialId: string | null, subject: Subject | null, initial: Question | null) {
  const client = useQueryClient();
  const toast = useToast();
  const refresh = useRefreshAreas();
  const [conversation] = useState(() => new LiveConversation(initialId, conversationServer));
  const state = useSyncExternalStore(conversation.subscribe, conversation.getState);
  const { id, link, messages } = state;
  const answering = isAnswering(state);
  const [draft, setDraft] = useDraft(id, initial);
  /** A última pergunta pediu análise profunda: a API 3.16.0 e anteriores não guardam, e refazer precisa pedir de novo. */
  const [deep, setDeep] = useState(false);

  useEffect(() => {
    let closed = false;
    const generation = session.generation();
    const invalidate = (queryKey: readonly unknown[]) => void client.invalidateQueries({ queryKey });
    /** A cópia guardada é a de antes do pedido: quem reabrir a conversa precisa lê-la de novo. */
    const readAgain = () => invalidate(KEYS.chat(conversation.getState().id));
    const disconnect = conversation.connect({
      refused: (error, question) => {
        // Quem saiu da conta ou trocou de escritório não tem mais esta caixa nem por que ser avisado.
        if (closed && generation !== session.generation()) return;
        let description: string | undefined;
        if (question && closed) {
          returnQuestion(client, conversation.getState().id, question);
          description = 'A pergunta ao Orvya IA voltou para a caixa da conversa.';
        } else if (question) setDraft((current) => putBack(question, current));
        if (error && !isStale(error)) toast.error(assistantError(error), { description });
      },
      changed: () => {
        invalidate(KEYS.chats);
        invalidate(STATUS_KEY);
        // Reaberta antes de o servidor ter o pedido, a conversa foi lida sem ele.
        if (closed) readAgain();
      },
      saved: (data) => {
        const queryKey = KEYS.chat(data.chat.id);
        // Uma leitura em curso traria a conversa de antes por cima desta.
        void client.cancelQueries({ queryKey }).then(() => client.setQueryData(queryKey, data));
      },
      reload: (chatId) => invalidate(KEYS.chat(chatId)),
      wrote: (tool) => {
        haptics.success();
        void refresh(...areasOf(tool));
      },
    });
    return () => {
      closed = true;
      if (isAnswering(conversation.getState())) readAgain();
      disconnect();
    };
  }, [conversation, client, toast, refresh, setDraft]);

  const detail = useQuery<Conversation | null>({
    queryKey: KEYS.chat(id),
    queryFn: ({ signal }) => conversationServer.load(id as string, signal),
    enabled: !!id && link !== 'receiving',
    retry: false,
    refetchInterval: ({ state: { data, error } }) =>
      !isNotFound(error) && (link === 'lost' || data?.messages.some((message) => message.live))
        ? POLL_MS
        : false,
  });
  const { data, dataUpdatedAt } = detail;
  useEffect(() => {
    if (data) conversation.receive(data);
    // A releitura pode vir igual à anterior: `dataUpdatedAt` avisa que ela aconteceu.
  }, [conversation, data, dataUpdatedAt]);

  useEffect(() => {
    let leftAt = 0;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background') leftAt = Date.now();
      if (next !== 'active') return;
      if (leftAt && Date.now() - leftAt > AWAY_MS) conversation.wake();
      leftAt = 0;
    });
    return () => subscription.remove();
  }, [conversation]);

  // A ligação de antes da queda da internet não volta, e o iPhone pode demorar a dizer que ela morreu.
  useEffect(
    () =>
      onlineManager.subscribe((online) => {
        if (online) conversation.wake();
      }),
    [conversation],
  );

  const focused = useIsFocused();
  const last = messages.at(-1);
  const was = useRef({ answering, focused });
  useEffect(() => {
    const before = was.current.answering;
    was.current = { answering, focused };
    if (before === answering) return;
    if (answering) {
      if (focused) AccessibilityInfo.announceForAccessibility('O Orvya IA está respondendo…');
      return;
    }
    // Vale também para a resposta que só o servidor escrevia: a lista e os créditos mudaram.
    void client.invalidateQueries({ queryKey: KEYS.chats });
    void client.invalidateQueries({ queryKey: STATUS_KEY });
    if (!focused) return;
    AccessibilityInfo.announceForAccessibility(endingOf(last));
    if (last?.status === 'FAILED' || (last && pendingOf(last).some((approval) => approval.danger)))
      haptics.warning();
    else haptics.tap();
  }, [answering, focused, last, client]);

  const page = pageOf(subject);
  return {
    ...state,
    answering,
    draft,
    setDraft,
    keyOf: conversation.keyOf,
    /** Lendo a conversa pela primeira vez. */
    loading: !!id && !messages.length && detail.isPending,
    error: messages.length ? null : detail.error,
    /** Excluída, aqui ou em outro aparelho, ou de outra pessoa. */
    missing: isNotFound(detail.error),
    /** Excluída na lista de conversas, com esta tela aberta por baixo. */
    deleted: !!id && data === null,
    reload: detail.refetch,
    send: (question: Question) => {
      haptics.tap();
      // Uma sugestão tocada segue sozinha: o que a pessoa já escreveu continua na caixa.
      setDraft((current) => (current === question ? EMPTY : current));
      setDeep(question.deep);
      conversation.send(question, async () => ({
        content: question.content.trim(),
        mentions: question.mentions.map(({ type, id: mentionId }) => ({ type, id: mentionId })),
        skill: question.skill?.id ?? null,
        ...(question.files.length > 0 && { attachments: onDevice(question.files) }),
        ...(question.deep && { deep: true }),
        ...(page && { page }),
      }));
    },
    regenerate: () => conversation.regenerate({ ...(deep && { deep }), ...(page && { page }) }),
    decide: (messageId: string, decisions: Parameters<LiveConversation['decide']>[1]) =>
      conversation.decide(messageId, decisions),
    stop: () => conversation.stop(),
  };
}
