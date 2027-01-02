import { useEffect, useRef, useState } from 'react';
import { Button, Icon, IconButton, useToast } from '@orvya/ui';
import { MessageResponse } from '@/components/ai-elements/message';
import {
  PromptInput,
  PromptInputBody,
  PromptInputProvider,
  PromptInputSubmit,
  PromptInputTextarea,
} from '@/components/ai-elements/prompt-input';
import { reasonMessage } from '@/lib/api';
import { AssistantLogo } from '@/modules/captain/brand';
import { useIaName } from '@/modules/captain/brand';
import { CAPTAIN_PLUGINS, CAPTAIN_REHYPE } from '@/modules/captain/chat/ItemCard';
import { splitSources } from '@/modules/captain/chat/sources';
import { knowledgeApi, type PreviewRun } from './api';

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  /** Não entra no histórico mandado ao servidor. */
  failed?: boolean;
}

/** Falas que o servidor aceita no histórico (Schemas::play) e o tamanho de cada uma, o mesmo da pergunta. */
const HISTORY = 24;
const MAX_TEXT = 8_000;

/**
 * Prévia da base (02/01/2027, pedido do dono; o bloco "Prévia" do Fin): pergunta ao Orvya IA como a equipe perguntaria, com a
 * base como está agora. Nada fica guardado nas conversas, e cada pergunta gasta créditos como no chat.
 */
export function KnowledgePreview({ onClose }: { onClose: () => void }) {
  const ia = useIaName();
  const toast = useToast();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [waiting, setWaiting] = useState<PreviewRun | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  /** Recomeçada a prévia, a resposta que ainda vinha é descartada. */
  const round = useRef(0);

  useEffect(() => {
    list.current?.scrollTo?.({ top: list.current.scrollHeight });
  }, [turns, waiting, busy]);

  const follow = async (run: () => Promise<PreviewRun>) => {
    const mine = round.current;
    setBusy(true);
    setWaiting(null);
    try {
      const r = await run();
      if (mine !== round.current) return;
      if (r.text) setTurns((now) => [...now, { role: 'assistant', content: r.text! }]);
      if (r.status === 'AWAITING_APPROVAL') setWaiting(r);
    } catch (e) {
      if (mine !== round.current) return;
      setTurns((now) => [...now, { role: 'assistant', content: reasonMessage(e), failed: true }]);
    } finally {
      if (mine === round.current) setBusy(false);
    }
  };

  const ask = (text: string) => {
    const message = text.trim();
    if (!message || busy || waiting) return false;
    const { length } = message;
    if (length > MAX_TEXT) {
      toast.error(
        `O texto tem ${length.toLocaleString('pt-BR')} caracteres; o limite é ${MAX_TEXT.toLocaleString('pt-BR')}.`,
      );
      return false;
    }
    const history = turns
      .filter((t) => !t.failed)
      .slice(-HISTORY)
      .map(({ role, content }) => ({ role, content: content.slice(0, MAX_TEXT) }));
    setTurns((now) => [...now, { role: 'user', content: message }]);
    void follow(() => knowledgeApi.preview(message, history));
    return true;
  };

  const decide = (approved: boolean) => {
    if (!waiting) return;
    const { runId, pending } = waiting;
    void follow(() =>
      knowledgeApi.decidePreview(
        runId,
        pending.map(({ callId }) => ({ callId, approved })),
      ),
    );
  };

  const restart = () => {
    round.current += 1;
    setTurns([]);
    setWaiting(null);
    setBusy(false);
  };

  return (
    <aside className="captain-preview" aria-label="Prévia">
      <header className="captain-preview-head">
        <h2 className="captain-head-title m-0 min-w-0 flex-1 truncate">Prévia</h2>
        <IconButton
          size="icon-sm"
          variant="ghost"
          label="Recomeçar a prévia"
          className="no-fill wa-head-button"
          disabled={!turns.length}
          onClick={restart}
        >
          <Icon name="sync-alt" aria-hidden />
        </IconButton>
        <IconButton
          size="icon-sm"
          variant="ghost"
          label="Fechar a prévia"
          className="no-fill wa-head-button"
          onClick={onClose}
        >
          <Icon name="times" aria-hidden />
        </IconButton>
      </header>
      <div ref={list} role="log" aria-label="Conversa de teste" className="captain-preview-log">
        {!turns.length && (
          <p className="captain-preview-hint">
            Pergunte algo para ver como o {ia} responde com a base de agora. Nada fica guardado nas conversas.
            Cada pergunta gasta créditos, como no chat.
          </p>
        )}
        {turns.map((turn, n) =>
          turn.role === 'user' ? (
            <p key={n} className="captain-preview-question">
              {turn.content}
            </p>
          ) : turn.failed ? (
            <p key={n} role="alert" className="m-0 text-sm text-destructive">
              {turn.content}
            </p>
          ) : (
            <div key={n} className="captain-response">
              <MessageResponse mode="static" plugins={CAPTAIN_PLUGINS} rehypePlugins={CAPTAIN_REHYPE}>
                {splitSources(turn.content).text}
              </MessageResponse>
            </div>
          ),
        )}
        {busy && (
          <div className="captain-live" role="status">
            <AssistantLogo tamanho={24} estado="pensando" rotulo="" />
            <span className="text-sm text-muted-foreground">Respondendo</span>
          </div>
        )}
        {waiting && (
          <div role="group" aria-label="Confirmação" className="captain-preview-confirm">
            <p className="m-0 text-sm">
              O {ia} quer usar uma ferramenta de fora do Orvya. A chamada é de verdade:
            </p>
            <ul className="m-0 flex flex-col gap-1 pl-5 text-sm">
              {waiting.pending.map((call) => (
                <li key={call.callId}>
                  <span className="font-medium">{call.title}</span>
                  {call.summary && <span className="text-muted-foreground"> · {call.summary}</span>}
                </li>
              ))}
            </ul>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => decide(true)}>
                Pode fazer
              </Button>
              <Button size="sm" variant="secondary" onClick={() => decide(false)}>
                Não fazer
              </Button>
            </div>
          </div>
        )}
      </div>
      <div className="captain-preview-dock">
        <PromptInputProvider>
          <PromptInput className="captain-composer" onSubmit={({ text }) => ask(text)}>
            <PromptInputBody>
              <PromptInputTextarea
                rows={1}
                data-composer-area="input"
                aria-label="Pergunta de teste"
                placeholder="Faça uma pergunta"
                className="max-h-40"
              />
            </PromptInputBody>
            <div data-composer-area="submit" className="flex items-center">
              <PromptInputSubmit disabled={busy || !!waiting} size="icon-xs" />
            </div>
          </PromptInput>
        </PromptInputProvider>
      </div>
    </aside>
  );
}
