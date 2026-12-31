import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Card, Field, FormModal, TextInput, useConfirm, useToast } from '@orvya/ui';
import { ApiError, api, errorMessage } from '@/lib/api';
import { date } from '@/lib/format';
import { popupFeatures } from '@/modules/connections/popup';
import { STATUS_KEY } from '../api';
import { CLAUDE_KEY, useClaudeConnection, type ClaudeConnection } from './api';
import { ClaudeIcon } from './ClaudeIcon';

const WINDOW = 'orvya-claude';
/** O código da página do Claude tem duas partes, separadas por #. */
const COMPLETE = /^[^\s#]+#[^\s#]+$/;

/** Integrações › Claude: a conta do Claude do escritório, que responde pelo Orvya IA de toda a equipe. */
export function ClaudeSettings() {
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const account = useClaudeConnection().data;
  const popup = useRef<Window | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = (data: ClaudeConnection) => {
    qc.setQueryData(CLAUDE_KEY, data);
    void qc.invalidateQueries({ queryKey: STATUS_KEY });
  };
  const close = () => {
    popup.current?.close();
    popup.current = null;
    setUrl(null);
    setCode('');
    setError(null);
  };

  const start = useMutation({
    mutationFn: () => api.post<{ url: string }>('/captain/claude/connection/start'),
    onSuccess: (data) => {
      if (popup.current && !popup.current.closed) popup.current.location.href = data.url;
      setUrl(data.url);
    },
    onError: (e) => {
      close();
      toast.error(errorMessage(e));
    },
  });
  const finish = useMutation({
    mutationFn: () =>
      api.post<ClaudeConnection>('/captain/claude/connection/code', { code: code.trim() }),
    onSuccess: (data) => {
      save(data);
      close();
      toast.success('Claude conectado.');
    },
    onError: (e) => {
      // Código pela metade: a conexão continua aberta. Nos outros casos ela acabou, e é preciso começar de novo.
      if (e instanceof ApiError && (e.fieldErrors.code || e.code === 'CLAUDE_CODIGO_INCOMPLETO')) {
        setError(e.fieldErrors.code ?? e.message);
        return;
      }
      close();
      toast.error(errorMessage(e));
    },
  });
  const disconnect = useMutation({
    mutationFn: () => api.del<ClaudeConnection>('/captain/claude/connection'),
    onSuccess: (data) => {
      save(data);
      toast.success('Claude desconectado.');
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const connect = () => {
    // A janela abre no próprio clique, ainda em branco, para o navegador não a bloquear.
    popup.current = window.open('', WINDOW, popupFeatures());
    start.mutate();
  };
  const cancel = () => {
    close();
    void api.del('/captain/claude/connection/start').catch(() => undefined);
  };
  const askDisconnect = async () => {
    const ok = await confirm({
      title: 'Desconectar o Claude?',
      message: 'O Orvya IA do escritório volta a usar os créditos do plano. As conversas continuam.',
      confirmLabel: 'Desconectar',
    });
    if (ok) disconnect.mutate();
  };

  const connected = !!account?.connected;
  const incomplete = !COMPLETE.test(code.trim());
  return (
    <div className="flex max-w-[960px] flex-col gap-6">
      <Card>
        <div className="flex flex-wrap items-center gap-4">
          <ClaudeIcon size={32} />
          <div className="min-w-0 flex-1">
            <p className="m-0 font-medium">
              {connected ? 'Conta do Claude conectada' : 'Nenhuma conta conectada'}
            </p>
            <p className="m-0 text-sm text-muted-foreground">
              {connected
                ? `Em uso por todo o escritório desde ${date(account?.connectedAt)}. Chave com final ${account?.tokenLast4}.`
                : account?.refused
                  ? 'O acesso venceu ou foi retirado. Conecte de novo.'
                  : 'Use uma conta do Claude com assinatura. Ela vale só para este escritório.'}
            </p>
          </div>
          {connected ? (
            <Button variant="outline" loading={disconnect.isPending} onClick={() => void askDisconnect()}>
              Desconectar
            </Button>
          ) : (
            <Button loading={start.isPending} onClick={connect}>
              Conectar o Claude
            </Button>
          )}
        </div>
      </Card>
      <ul className="m-0 flex list-disc flex-col gap-1 pl-5 text-sm text-muted-foreground">
        <li>
          O Orvya IA de toda a equipe passa a usar o plano desta conta, sem gastar os créditos do escritório.
        </li>
        <li>
          As perguntas e os dados do escritório que elas consultam são enviados à Anthropic por esta conta.
        </li>
        <li>
          Quando o limite de uso do plano acabar, o Orvya IA espera ele voltar. Quem conectou o próprio ChatGPT
          continua com ele.
        </li>
      </ul>
      <FormModal
        open={!!url}
        onClose={cancel}
        title="Conclua a conexão na janela do Claude"
        confirmLabel="Conectar"
        loading={finish.isPending}
        disabled={incomplete}
        onConfirm={() => {
          setError(null);
          finish.mutate();
        }}
      >
        <ol className="m-0 flex list-decimal flex-col gap-1 pl-5 text-sm text-muted-foreground">
          <li>Entre na conta do Claude do escritório e autorize o acesso.</li>
          <li>Copie o código que a página mostrar.</li>
          <li>Volte para cá e cole o código abaixo.</li>
        </ol>
        <Field label="Código do Claude" required htmlFor="claude-code" error={error}>
          <TextInput
            id="claude-code"
            autoComplete="off"
            spellCheck={false}
            value={code}
            invalid={!!error}
            onChange={(e) => {
              setCode(e.target.value);
              setError(null);
            }}
          />
        </Field>
        <div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (url) popup.current = window.open(url, WINDOW, popupFeatures());
            }}
          >
            Abrir a janela de novo
          </Button>
        </div>
      </FormModal>
    </div>
  );
}
