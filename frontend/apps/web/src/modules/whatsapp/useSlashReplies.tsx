import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button, Icon, IconButton, Tooltip, useToast, type MarkedInputHandle } from '@orvya/ui';
import { api, errorMessage } from '@/lib/api';
import { useQuickReplies, type QuickReply } from './api';
import { missingVariables } from './format';
import { FormattedLine } from './FormattedText';
import { LIST_FOOT, LIST_OPTIONS, LIST_PANEL, optionClass } from './listPanel';
import { findSlash, matchReplies, type Slash } from './quickTrigger';

export type OpenReplies = (open: { create?: string; edit?: QuickReply } | null) => void;

/**
 * Respostas rápidas pela "/", na caixa da conversa e na legenda dos arquivos: a lista (`list`) abre sobre o campo, as setas
 * escolhem, e o texto entra com os dados do cliente e do processo. Quem envia é a pessoa.
 */
export function useSlashReplies({
  conversationId,
  input,
  scope,
  textOnly = false,
  onInserted,
  onManage,
}: {
  conversationId: string;
  input: RefObject<MarkedInputHandle | null>;
  /** O que o campo edita (o arquivo da legenda): ao mudar, a lista fecha e o texto a caminho não entra. */
  scope?: string;
  /** Sem as respostas que são só um anexo. */
  textOnly?: boolean;
  onInserted?: (reply: QuickReply) => void;
  onManage: OpenReplies;
}) {
  const toast = useToast();
  const replies = useQuickReplies();
  const listId = useId();
  const optionId = (n: number) => `${listId}-o${n}`;
  /** Lista fechada com Escape: não reabre enquanto a mesma "/" continuar no texto. */
  const dismissed = useRef<number | null>(null);
  const [slash, setSlash] = useState<Slash | null>(null);
  const [active, setActive] = useState(0);
  const latestScope = useRef(scope);
  latestScope.current = scope;

  const usable = (replies.data ?? []).filter((r) => !textOnly || !!r.body);
  const options = slash ? matchReplies(usable, slash.query) : [];
  const activeIndex = Math.min(active, Math.max(0, options.length - 1));

  useEffect(() => {
    dismissed.current = null;
    setSlash(null);
  }, [scope]);

  useEffect(() => {
    if (slash) document.getElementById(optionId(activeIndex))?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, slash]);

  const focus = () => requestAnimationFrame(() => input.current?.focus());

  const detect = (value: string, caret: number) => {
    const found = findSlash(value, caret);
    if (!found) dismissed.current = null;
    if (!found || dismissed.current === found.start) return setSlash(null);
    if (found.query !== slash?.query) setActive(0);
    setSlash(found);
  };

  const closeList = () => {
    if (slash) dismissed.current = slash.start;
    setSlash(null);
  };

  const insert = useMutation({
    mutationFn: async ({ reply }: { reply: QuickReply; at: Slash; before: string; scope?: string }) =>
      /\{\{/.test(reply.body)
        ? (
            await api.post<{ body: string }>(`/whatsapp/conversations/${conversationId}/fill`, {
              body: reply.body,
            })
          ).body
        : reply.body,
    onSuccess: (body, { reply, at, before, scope: from }) => {
      // O texto, ou o arquivo, mudou enquanto os dados chegavam: não escreve por cima do que a pessoa digitou.
      if (latestScope.current !== from || (input.current && input.current.value !== before)) return;
      const gap = missingVariables(body)[0];
      const start = at.start + (gap ? body.indexOf(gap) : body.length);
      input.current?.replaceRange(at.start, at.end, body, [start, start + (gap?.length ?? 0)]);
      focus();
      onInserted?.(reply);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const choose = (reply: QuickReply | undefined) => {
    if (!reply || !slash || insert.isPending) return;
    insert.mutate({ reply, at: slash, before: input.current?.value ?? '', scope });
    setSlash(null);
  };

  /** Pelo menu: põe a barra no lugar do cursor e abre a lista. */
  const open = () => {
    const el = input.current;
    if (!el) return;
    const at = el.selectionStart;
    dismissed.current = null;
    el.replaceRange(at, el.selectionEnd, at > 0 && !/\s/.test(el.value[at - 1]) ? ' /' : '/');
    focus();
  };

  /** `true`: a tecla era da lista. */
  const onKeyDown = (e: KeyboardEvent): boolean => {
    if (!slash) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (options.length)
        setActive((activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') && options.length)
      choose(options[activeIndex]);
    else if (e.key === 'Escape') closeList();
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };

  const list = slash && (
    <div className={`${LIST_PANEL} inset-x-0`}>
      <ul id={listId} role="listbox" aria-label="Respostas rápidas" className={LIST_OPTIONS}>
        {options.map((r, n) => (
          <li
            key={r.id}
            role="presentation"
            className={optionClass(n === activeIndex)}
            // O foco fica no campo de texto: o clique escolhe sem tirá-lo de lá.
            onMouseDown={(e) => e.preventDefault()}
            onMouseMove={() => n !== activeIndex && setActive(n)}
            onClick={() => choose(r)}
          >
            <div
              id={optionId(n)}
              role="option"
              aria-selected={n === activeIndex}
              tabIndex={-1}
              className="flex min-w-0 flex-1 items-center gap-3"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">
                  {r.shortcut ? `/${r.shortcut}` : r.name}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {r.body ? <FormattedLine text={r.body} /> : r.attachment?.name}
                </span>
              </span>
              {r.attachment && (
                <>
                  <Tooltip content={r.attachment.name}>
                    <span
                      aria-hidden
                      className="flex size-8 shrink-0 items-center justify-center rounded-control-md bg-muted"
                    >
                      <Icon name={r.attachment.type === 'image' ? 'file-image' : 'paperclip'} size="sm" />
                    </span>
                  </Tooltip>
                  <span className="sr-only">Com anexo</span>
                </>
              )}
            </div>
            {r.canEdit && (
              <IconButton
                label={`Editar ${r.shortcut ? `/${r.shortcut}` : r.name}`}
                variant="ghost"
                size="icon-xs"
                tabIndex={-1}
                className="no-fill wa-mini-button"
                onClick={(e) => {
                  e.stopPropagation();
                  closeList();
                  onManage({ edit: r });
                }}
              >
                <Icon name="edit" />
              </IconButton>
            )}
          </li>
        ))}
        {!options.length && (
          <li role="presentation" className="px-3 py-2 text-xs text-muted-foreground">
            {replies.isLoading
              ? 'Carregando…'
              : replies.isError
                ? errorMessage(replies.error)
                : slash.query
                  ? `Nenhuma resposta rápida com “${slash.query}”.`
                  : 'Nenhuma resposta rápida ainda. Crie a primeira e use com a barra.'}
          </li>
        )}
      </ul>
      <div className={LIST_FOOT} onMouseDown={(e) => e.preventDefault()}>
        <Button
          size="sm"
          variant="ghost"
          icon={<Icon name="plus" />}
          onClick={() => {
            const query = slash.query;
            closeList();
            onManage({ create: options.length ? '' : query });
          }}
        >
          {slash.query && !options.length && replies.isSuccess
            ? `Criar /${slash.query}`
            : 'Nova resposta rápida'}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto"
          onClick={() => {
            closeList();
            onManage({});
          }}
        >
          Gerenciar
        </Button>
      </div>
    </div>
  );

  return {
    /** A lista está aberta. */
    on: !!slash,
    /** O texto escolhido ainda está sendo preenchido. */
    pending: insert.isPending,
    list,
    detect,
    open,
    hide: () => setSlash(null),
    onKeyDown,
    aria: {
      'aria-autocomplete': 'list' as const,
      'aria-controls': slash ? listId : undefined,
      'aria-activedescendant': slash && options.length ? optionId(activeIndex) : undefined,
    },
  };
}
