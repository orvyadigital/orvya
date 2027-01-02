import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRightIcon } from '@orvya/ui/icons';
import { Button, highlight, Icon, Modal, Popover, SearchBox } from '@orvya/ui';
import { parseMatterRecordNumber } from '@orvya/shared';
import { cn } from '@orvya/ui/lib/utils';
import { Command, CommandItem, CommandList } from '@orvya/ui/shadcn/command';
import { api } from '@/lib/api';
import { useDebounced } from '@/lib/useDebounced';
import { useMe } from '@/lib/auth';
import { APP_NAV_ICONS } from '@/layouts/navIcons';
import type { SearchResult } from '@/modules/search/types';
import { ActivityTypeIcon } from './ActivityTypeIcon';

const ACTIVITY = { task: 'TASK', deadline: 'DEADLINE', hearing: 'HEARING', event: 'EVENT' } as const;
/** O ícone do que foi encontrado (02/01/2027, pedido do dono): o do tipo da atividade ou o do item do menu. */
function ResultIcon({ type }: { type: SearchResult['type'] }) {
  const props = { className: 'mt-0.5 shrink-0 text-muted-foreground', 'aria-hidden': true };
  if (type in ACTIVITY) return <ActivityTypeIcon type={ACTIVITY[type as keyof typeof ACTIVITY]} {...props} />;
  const place = type === 'contact' ? 'contacts' : type === 'consultation' ? 'consultations' : 'matters';
  return <Icon name={APP_NAV_ICONS[place]} {...props} />;
}

/** Valor do `Command` sem opção ativa (nenhum item tem esse valor). */
const NONE = '-';

/**
 * Busca do cabeçalho no celular: o destino escolhido fecha o modal. O modal fica preso ao topo: o campo não pula
 * enquanto os resultados crescem, e a lista fica acima do teclado.
 */
export function useMobileHeaderSearch() {
  const { key } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [key]);
  return {
    show: () => setOpen(true),
    dialog: (
      <Modal open={open} title="Pesquisar no escritório" onClose={() => setOpen(false)}>
        <HeaderSearch inlineResults />
      </Modal>
    ),
  };
}

/**
 * Pesquisa global do cabeçalho: o campo fica no cabeçalho (combobox) e as sugestões num `Popover`
 * com `Command`. O teclado é tratado aqui para manter o comportamento original: nenhuma sugestão vem
 * pré-selecionada, Enter sem sugestão ativa abre a página de resultados e Esc fecha só a lista.
 */
export function HeaderSearch({ className, inlineResults }: { className?: string; inlineResults?: boolean }) {
  const me = useMe();
  const navigate = useNavigate();
  const location = useLocation();
  const form = useRef<HTMLFormElement>(null);
  const [list, setList] = useState<HTMLDivElement | null>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const term = text.trim();
  const debounced = useDebounced(term, 250);
  const canSearch = term.length >= 2 || parseMatterRecordNumber(term) !== null;
  // Sem termo não há o que sugerir (desde 09/12/2026, sem as pesquisas recentes): a lista só abre com algo digitado.
  const show = open && !!term;
  const query = useQuery({
    queryKey: ['search', 'header', me.user.id, me.tenant?.id, debounced],
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      api.get<SearchResult[]>('/search', { q: debounced, type: 'all', limit: 3 }, { signal }),
    enabled: show && canSearch && debounced === term,
    staleTime: 30_000,
    retry: false,
  });
  const pending = canSearch && (debounced !== term || query.isFetching);
  const results = !pending && debounced === term ? (query.data ?? []).slice(0, 8) : [];
  const optionCount = results.length + (canSearch ? 1 : 0);
  // Opções navegáveis na ordem do DOM: resultados e, por último, "Ver todos os resultados".
  const option = (index: number) =>
    list?.querySelectorAll<HTMLElement>('[cmdk-item]:not([aria-disabled="true"])')[index];

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  useEffect(close, [location.pathname, location.search]);
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') return;
      const input = form.current?.querySelector('input');
      if (!input || input.getClientRects().length === 0) return;
      event.preventDefault();
      input.focus();
      setOpen(true);
    };
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, []);
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (form.current?.contains(target) || list?.closest('[data-slot="popover-content"]')?.contains(target))
        return;
      close();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [list]);
  useEffect(() => {
    if (show && active >= 0) option(active)?.scrollIntoView?.({ block: 'nearest' });
  });

  const allResults = () => {
    if (!canSearch) return;
    close();
    navigate(`/app/search?q=${encodeURIComponent(term)}`);
  };
  const choose = (index: number) => {
    const result = results[index];
    if (!result) {
      allResults();
      return;
    }
    close();
    setText('');
    navigate(result.link);
  };
  const message = !term
    ? null
    : !canSearch
      ? 'Digite ao menos 2 caracteres ou o número da ficha.'
      : pending
        ? 'Pesquisando…'
        : query.isError
          ? 'Não foi possível carregar a pesquisa.'
          : results.length === 0
            ? 'Nenhum resultado encontrado.'
            : null;
  const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

  const field = (
    <SearchBox
      appearance="outline"
      inputLabel="Pesquisar"
      role="combobox"
      aria-autocomplete="list"
      aria-expanded={show}
      aria-controls={show ? list?.id : undefined}
      aria-activedescendant={show && active >= 0 ? option(active)?.id : undefined}
      className="w-full"
      value={text}
      maxLength={100}
      clearOnEscape={false}
      onClick={() => setOpen(true)}
      onFocus={() => setOpen(true)}
      onChange={(next) => {
        setText(next);
        setActive(-1);
        setOpen(true);
      }}
      onKeyDown={(event) => {
        if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && (optionCount > 0 || canSearch)) {
          event.preventDefault();
          setOpen(true);
          setActive((value) =>
            event.key === 'ArrowDown'
              ? Math.min(value + 1, optionCount - 1)
              : value < 0
                ? optionCount - 1
                : Math.max(0, value - 1),
          );
        } else if (event.key === 'Enter' && show && active >= 0 && !pending) {
          event.preventDefault();
          choose(active);
        } else if (event.key === 'Escape' && show) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    />
  );
  const suggestions = (
    <>
      <Command
        // O mesmo respiro dos menus e das listas de opções: 4 px em volta, para o destaque arredondado das opções não
        // encostar nas bordas do painel.
        className={cn('rounded-none p-1', active < 0 && 'header-search-no-active')}
        shouldFilter={false}
        value={active >= 0 ? `opcao-${active}` : NONE}
        onValueChange={(value) => {
          const index = Number(value.replace('opcao-', ''));
          if (value.startsWith('opcao-') && Number.isFinite(index)) setActive(index);
        }}
      >
        <CommandList
          ref={setList}
          label="Sugestões de pesquisa"
          aria-busy={pending || undefined}
          className="p-0"
        >
          {message && (
            <CommandItem disabled value="mensagem">
              {message}
            </CommandItem>
          )}
          {term &&
            results.map((result, index) => (
              <CommandItem
                key={`${result.type}:${result.id}`}
                value={`opcao-${index}`}
                className="cursor-pointer items-start [overflow-wrap:anywhere]"
                onMouseDown={keepFocus}
                onSelect={() => choose(index)}
              >
                <ResultIcon type={result.type} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  {/* Texto dos resultados no peso do corpo; o `highlight` deixa em 600 o que a pessoa digitou. */}
                  <span className="text-sm text-foreground">{highlight(result.title, term)}</span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="sr-only">{result.typeLabel}</span>
                    {result.subtitle && <span>{highlight(result.subtitle, term)}</span>}
                  </span>
                </span>
              </CommandItem>
            ))}
          {canSearch && (
            <CommandItem
              value={`opcao-${results.length}`}
              className="cursor-pointer justify-between text-primary-text data-[selected=true]:text-primary-text-hover"
              onMouseDown={keepFocus}
              onSelect={allResults}
            >
              <span className="min-w-0 [overflow-wrap:anywhere]">
                Ver todos os resultados para “<b className="font-semibold">{term}</b>”
              </span>{' '}
              <ArrowRightIcon />
            </CommandItem>
          )}
        </CommandList>
      </Command>
      {canSearch && query.isError && (
        <Button
          type="button"
          variant="link"
          size="sm"
          onMouseDown={keepFocus}
          onClick={() => void query.refetch()}
        >
          Tentar novamente
        </Button>
      )}
    </>
  );
  return (
    <form
      ref={form}
      className={cn('header-search relative w-full min-w-0 max-w-full shrink', className)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false);
      }}
      role="search"
      aria-label="Pesquisa global"
      onSubmit={(event) => {
        event.preventDefault();
        allResults();
      }}
    >
      {field}
      {/* No celular os resultados rolam no corpo do próprio diálogo: não ficam cortados por um popover dentro dele. */}
      {inlineResults ? (
        show && <div className="header-search-results">{suggestions}</div>
      ) : (
        <Popover
          variant="filter"
          anchor={form}
          open={show}
          onClose={() => setOpen(false)}
          label="Sugestões de pesquisa"
          matchWidth
          portalContainer={form.current}
          sideOffset={0}
          className="header-search-results"
        >
          {suggestions}
        </Popover>
      )}
    </form>
  );
}
