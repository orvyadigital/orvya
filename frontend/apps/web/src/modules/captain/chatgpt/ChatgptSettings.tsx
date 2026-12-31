import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Field, Select, useConfirm, useToast } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { date } from '@/lib/format';
import { usePersonalConnect } from '@/modules/connections/usePersonalConnect';
import { STATUS_KEY } from '../api';
import {
  CHATGPT_MODELS_KEY,
  CHATGPT_STATUS_KEY,
  fetchChatgptStatus,
  useChatgptStatus,
  useRefreshChatgpt,
  type ChatgptModels,
  type ChatgptStatus,
} from './api';
import { ChatgptIcon } from './ChatgptIcon';

const start = () => api.post<{ url: string }>('/chatgpt/connect');
const check = async () => (await fetchChatgptStatus()).connected;

/** Integrações › ChatGPT: a conta da própria pessoa, que responde no lugar do Orvya IA enquanto estiver conectada. */
export function ChatgptSettings() {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const refresh = useRefreshChatgpt();
  const status = useChatgptStatus().data;
  const connected = !!status?.connected;
  const { connect, busy, dialog } = usePersonalConnect({
    service: 'chatgpt',
    name: 'ChatGPT',
    start,
    check,
    onConnected: refresh,
  });
  const models = useQuery({
    queryKey: CHATGPT_MODELS_KEY,
    queryFn: ({ signal }) => api.get<ChatgptModels>('/chatgpt/models', undefined, { signal }),
    enabled: connected,
    staleTime: 5 * 60_000,
    retry: false,
  });
  // Os modelos falham quando a OpenAI recusa a conta: relê a situação, que passa a oferecer entrar de novo.
  useEffect(() => {
    if (models.isError) void qc.invalidateQueries({ queryKey: STATUS_KEY });
  }, [models.isError, qc]);
  const choose = useMutation({
    mutationFn: (model: string) => api.put<ChatgptModels>('/chatgpt/model', { model }),
    onSuccess: (data) => {
      qc.setQueryData(CHATGPT_MODELS_KEY, data);
      toast.success('Modelo salvo.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const disconnect = useMutation({
    mutationFn: () => api.del<ChatgptStatus>('/chatgpt/connection'),
    onSuccess: (data) => {
      qc.setQueryData(CHATGPT_STATUS_KEY, data);
      refresh();
      toast.success('ChatGPT desconectado.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const askDisconnect = async () => {
    const agreed = await confirm({
      title: 'Desconectar o ChatGPT?',
      message: 'Quem responde volta a ser o Orvya IA. Suas conversas continuam.',
      confirmLabel: 'Desconectar',
    });
    if (agreed) disconnect.mutate();
  };
  return (
    <div className="flex max-w-[960px] flex-col gap-6">
      <Card>
        <div className="flex flex-wrap items-center gap-4">
          <ChatgptIcon size={32} />
          <div className="min-w-0 flex-1">
            <p className="m-0 font-medium [overflow-wrap:anywhere]">
              {status?.email ?? 'Nenhuma conta conectada'}
            </p>
            <p className="m-0 text-sm text-muted-foreground">
              {connected
                ? `Usando o seu plano do ChatGPT desde ${date(status?.connectedAt)}`
                : status?.email
                  ? 'O acesso venceu ou foi retirado. Entre de novo.'
                  : 'Só você usa a conta que conectar.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {connected && (
              <Button asChild variant="outline">
                <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">
                  Gerenciar uso
                </a>
              </Button>
            )}
            {!connected && (
              <Button loading={busy} onClick={() => void connect()}>
                Entrar com o ChatGPT
              </Button>
            )}
            {status?.email && (
              <Button variant="outline" loading={disconnect.isPending} onClick={() => void askDisconnect()}>
                Desconectar
              </Button>
            )}
          </div>
        </div>
      </Card>
      {connected && (models.data || models.isError) && (
        <div className="w-full max-w-sm">
          <Field
            label="Modelo"
            htmlFor="chatgpt-model"
            error={models.isError ? errorMessage(models.error) : null}
          >
            <Select
              id="chatgpt-model"
              value={models.data?.model ?? ''}
              disabled={!models.data || choose.isPending}
              onChange={(e) => choose.mutate(e.target.value)}
              options={(models.data?.models ?? []).map((m) => ({ value: m.id, label: m.name }))}
            />
          </Field>
        </div>
      )}
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
        <li>
          O chat, os resumos, os textos e as respostas sugeridas passam a usar o seu ChatGPT, sem gastar os
          créditos do escritório.
        </li>
        <li>
          Suas perguntas e os dados do escritório que elas consultam são enviados à OpenAI pela sua conta.
        </li>
        <li>
          A pesquisa em sites oficiais, a triagem automática, as respostas automáticas do WhatsApp e a base de
          conhecimento continuam só com o Orvya IA.
        </li>
      </ul>
      {dialog}
    </div>
  );
}
