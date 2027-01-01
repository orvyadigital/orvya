import { useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, Field, TextInput, useToast } from '@orvya/ui';
import { ApiError, api, errorMessage } from '@/lib/api';
import { ENGINE_NAME } from '@/modules/captain/brand';
import { ConnectDialog, type ConnectPhase } from '@/modules/connections/ConnectDialog';
import { claudeGuide } from '@/modules/connections/guides';
import { popupFeatures } from '@/modules/connections/popup';
import { STATUS_KEY } from '../api';
import { CLAUDE_KEY, useClaudeConnection, type ClaudeConnection } from './api';
import { ClaudeIcon } from './ClaudeIcon';

const WINDOW = 'orvya-claude';
/** O código da página do Claude tem duas partes, separadas por #. */
const COMPLETE = /^[^\s#]+#[^\s#]+$/;

/** Guarda a situação que a API devolveu; muda também quem responde no app todo. */
export function useSaveClaude() {
  const qc = useQueryClient();
  return (data: ClaudeConnection) => {
    qc.setQueryData(CLAUDE_KEY, data);
    void qc.invalidateQueries({ queryKey: STATUS_KEY });
  };
}

/** A janela que conecta a conta do Claude do escritório: apresentação, passos e o código que a página do Claude mostra. */
export function useClaudeConnect(enabled = true) {
  const toast = useToast();
  const save = useSaveClaude();
  const known = !!useClaudeConnection(enabled).data?.status;
  const guide = useMemo(() => claudeGuide(<ClaudeIcon size={24} />, ENGINE_NAME.orvya), []);
  const popup = useRef<Window | null>(null);
  const [phase, setPhase] = useState<ConnectPhase>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const reset = (next: ConnectPhase) => {
    popup.current?.close();
    popup.current = null;
    setUrl(null);
    setCode('');
    setError(null);
    setPhase(next);
  };
  const start = useMutation({
    mutationFn: () => api.post<{ url: string }>('/captain/claude/connection/start'),
    onSuccess: (data) => {
      if (popup.current && !popup.current.closed) popup.current.location.href = data.url;
      setUrl(data.url);
      setPhase('waiting');
    },
    onError: (e) => {
      reset('steps');
      toast.error(errorMessage(e));
    },
  });
  const finish = useMutation({
    mutationFn: () => api.post<ClaudeConnection>('/captain/claude/connection/code', { code: code.trim() }),
    onSuccess: (data) => {
      save(data);
      reset(null);
      toast.success('Claude conectado.');
    },
    onError: (e) => {
      // Código pela metade: a conexão continua aberta. Nos outros casos ela acabou, e é preciso começar de novo.
      if (e instanceof ApiError && (e.fieldErrors.code || e.code === 'CLAUDE_CODIGO_INCOMPLETO')) {
        setError(e.fieldErrors.code ?? e.message);
        return;
      }
      reset('steps');
      toast.error(errorMessage(e));
    },
  });
  const close = () => {
    const started = !!url;
    reset(null);
    if (started) void api.del('/captain/claude/connection/start').catch(() => undefined);
  };

  const dialog = (
    <ConnectDialog
      guide={guide}
      phase={phase}
      known={known}
      onPhase={setPhase}
      onClose={close}
      launch={{
        loading: start.isPending,
        run: () => {
          // A janela abre no próprio clique, ainda em branco, para o navegador não a bloquear.
          popup.current = window.open('', WINDOW, popupFeatures());
          start.mutate();
        },
      }}
      finish={{
        title: 'Cole o código do Claude',
        label: 'Conectar',
        loading: finish.isPending,
        disabled: !COMPLETE.test(code.trim()),
        run: () => {
          setError(null);
          finish.mutate();
        },
        content: (
          <>
            <p className="m-0 text-sm text-muted-foreground">
              Autorize o acesso na janela do Claude, copie o código que a página mostrar e cole abaixo.
            </p>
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
          </>
        ),
      }}
    />
  );
  return { connect: () => setPhase(known ? 'steps' : 'intro'), busy: start.isPending, dialog };
}
