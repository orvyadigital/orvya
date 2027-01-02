import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { fold } from '@orvya/shared/whatsapp';
import { Button, Dropdown, Icon, useFileSources, useToast, type MenuItem } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import {
  PromptInput,
  PromptInputAttachment,
  PromptInputAttachments,
  PromptInputBody,
  PromptInputButton,
  PromptInputHeader,
  PromptInputProvider,
  PromptInputSubmit,
  PromptInputTextarea,
  PromptInputTools,
  usePromptInputController,
  type PromptInputFileFilter,
  type PromptInputMessage,
} from '@/components/ai-elements/prompt-input';
import { APP_NAV_ICONS } from '@/layouts/navIcons';
import { errorMessage } from '@/lib/api';
import { MENTION_META, searchMentions, type ChatMention, type ChatSkill, type MentionType } from './api';
import {
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENTS,
  MAX_TEXT_FILE_CHARS,
  attachmentIcon,
  checkAttachments,
  toComposerAttachment,
  type ComposerAttachment,
} from './attachments';

/** Ícone de cada habilidade do / (o servidor manda o id; o desenho é do app). */
const SKILL_ICON: Record<string, IconName> = {
  resumo: APP_NAV_ICONS.matters,
  agenda: APP_NAV_ICONS.calendar,
  publicacoes: APP_NAV_ICONS.publications,
  audiencia: 'gavel',
  cliente: APP_NAV_ICONS.contacts,
  explicar: 'comment-dot',
  minuta: APP_NAV_ICONS.documents,
  email: 'envelope',
  revisar: 'pen-to-square',
  prazo: APP_NAV_ICONS.calculations,
  tarefas: 'tasks',
  financeiro: APP_NAV_ICONS.financial,
  cobranca: APP_NAV_ICONS.charges,
  assinatura: APP_NAV_ICONS.signatures,
  analisar: 'layer-group',
};

/**
 * "/analisar" na lista do "/": não é uma habilidade do servidor, é o mesmo que a Análise profunda do menu "+" (a resposta
 * vai para a rota Forte). Escolhida, liga o modo e sai do texto.
 */
const DEEP_SKILL: ChatSkill = {
  id: 'analisar',
  label: 'Análise profunda',
  group: 'Modo de resposta',
  description: 'Resposta mais cuidadosa, para casos que pedem análise detalhada.',
  mention: null,
  placeholder: '',
};
/** "/analisar" digitado à mão no começo do texto. */
const DEEP_COMMAND = /^\/analisar(?:\s+|$)/i;
/** Os mesmos ícones dos módulos no menu do app (layouts/navIcons.ts). */
const MENTION_ICON: Record<MentionType, IconName> = {
  matter: APP_NAV_ICONS.matters,
  contact: APP_NAV_ICONS.contacts,
  activity: APP_NAV_ICONS.calendar,
  document: APP_NAV_ICONS.documents,
  publication: APP_NAV_ICONS.publications,
};
export const skillIcon = (id: string | null | undefined): IconName => (id && SKILL_ICON[id]) || 'sparkles';

/** Glifo da lista do @: 14 px no cinza claro, sem caixa nem cor de módulo (09/12/2026). */
const PICKER_ICON = 'mt-0.5 size-3.5! shrink-0 text-muted-foreground/70';
export const mentionIcon = (type: MentionType): IconName => MENTION_ICON[type] ?? 'file-alt';

// Gatilhos pelo texto antes do cursor: "@" (até cinco palavras, para nomes com sobrenome) e "/" (uma palavra), sempre
// no começo ou depois de espaço: e-mails, datas (12/03) e endereços (https://) não abrem a lista.
const MENTION_TRIGGER = /(?:^|\s)@((?:[^\s@]+(?: [^\s@]+){0,4} ?)?)$/u;
const SKILL_TRIGGER = /(?:^|\s)\/([\p{L}\p{N}-]{0,30})$/u;
const MAX_MENTIONS = 6;
/** Caracteres que o servidor aceita numa mensagem. O campo não corta: o que passa fica inteiro na caixa, com o aviso. */
const MAX_TEXT = 8_000;
/** Texto do campo vazio, quando não há habilidade escolhida. */
const placeholderFor = (name: string) => `Pergunte ou peça ao ${name}`;
/** O que a caixa aceita, para a leitura de tela. */
const HINTS =
  'Pergunte qualquer coisa... Digite @ para selecionar processos, pessoas, atividades... Digite / para usar uma habilidade';

type Picker = { kind: 'mention' | 'skill'; query: string; start: number; end: number };

export interface ComposerSubmit {
  content: string;
  mentions: ChatMention[];
  skill: ChatSkill | null;
  /** Arquivos colados (Ctrl+V), arrastados ou escolhidos no "+". */
  attachments: ComposerAttachment[];
  /** Análise profunda (no menu + ou /analisar): a resposta vai para a rota Forte. */
  deep?: boolean;
}

export interface ComposerHandle {
  focus: () => void;
  /** Escolhe a habilidade; se ela pede um item (@processo, @contato), abre a busca filtrada nesse tipo. */
  applySkill: (skill: ChatSkill) => void;
  /** Abre a lista de "@" como se a pessoa tivesse digitado. */
  openPicker: () => void;
  /** Devolve o que foi enviado, quando o envio falhou antes de começar: entra antes do que já estiver na caixa. */
  restore: (value: ComposerSubmit) => void;
  /** Preenche a caixa vinda de outra tela (?q=, ?skill=, ?mention=); só abre a busca se a habilidade pedir um item que não veio. */
  prefill: (value: { text?: string; skill?: ChatSkill | null; mention?: ChatMention | null }) => void;
}

interface ComposerProps {
  /** Quem responde: o Orvya IA ou o ChatGPT da pessoa. */
  name?: string;
  skills: ChatSkill[];
  mentionTypes: MentionType[];
  /** O Orvya IA pode responder agora (configurado, permissão e teto do mês). */
  usable: boolean;
  unusableReason?: string | null;
  busy: boolean;
  autoFocus?: boolean;
  /** Devolve `false` quando não enviou: a caixa fica como está. */
  onSubmit: (value: ComposerSubmit) => void | boolean;
  onStop: () => void;
  onNewChat?: () => void;
}

/**
 * Caixa de mensagem do chat do Orvya IA, no Prompt Input do AI Elements (components/ai-elements/prompt-input.tsx): o texto
 * cresce com o conteúdo; "@" cita um item do escritório (processo, contato, atividade, documento ou publicação, buscados
 * no servidor com as permissões de quem pergunta) e "/" escolhe uma habilidade (instruções prontas para uma tarefa do dia
 * a dia). Os itens e a habilidade viram selos acima do texto e seguem para o servidor como ids, conferidos lá; os anexos
 * (colados, arrastados ou do "+") são conferidos ao entrar, com os tipos e limites do servidor. Enter envia, Shift+Enter
 * quebra a linha; com a lista aberta, as setas escolhem, Enter ou Tab confirmam e Escape fecha.
 */
export const Composer = forwardRef<ComposerHandle, ComposerProps>(function Composer(props, ref) {
  const toast = useToast();
  // Recria a cada render: a caixa lê sempre a versão atual (o `usable` de agora).
  const filterFiles: PromptInputFileFilter = (incoming, current) => {
    if (!props.usable) return [];
    const { files, error } = checkAttachments(
      current.map((f) => ({ size: f.file?.size ?? 0 })),
      incoming,
    );
    if (error) toast.error(error);
    return files;
  };
  return (
    <PromptInputProvider filterFiles={filterFiles}>
      <ComposerBox ref={ref} {...props} />
    </PromptInputProvider>
  );
});

const ComposerBox = forwardRef<ComposerHandle, ComposerProps>(function ComposerBox(
  {
    name = 'Orvya IA',
    skills,
    mentionTypes,
    usable,
    unusableReason,
    busy,
    autoFocus,
    onSubmit,
    onStop,
    onNewChat,
  },
  ref,
) {
  const toast = useToast();
  const sources = useFileSources();
  const { textInput, attachments } = usePromptInputController();
  const text = textInput.value;
  const setText = textInput.setInput;
  const files = attachments.files;
  const [mentions, setMentions] = useState<ChatMention[]>([]);
  const [skill, setSkill] = useState<ChatSkill | null>(null);
  /** Análise profunda ligada para a próxima mensagem; desliga sozinha depois do envio. */
  const [deep, setDeep] = useState(false);
  const [dragging, setDragging] = useState(false);
  /** Largura da caixa: ao mudar (janela, painel), o texto pode ocupar mais ou menos linhas. */
  const [boxWidth, setBoxWidth] = useState(0);
  const [picker, setPicker] = useState<Picker | null>(null);
  const [mentionType, setMentionType] = useState<MentionType | null>(null);
  const [active, setActive] = useState(0);
  const [results, setResults] = useState<{
    query: string;
    type: MentionType | null;
    items: ChatMention[];
    error?: string;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);
  /** Gatilho fechado com Escape: não reabre enquanto o mesmo "@"/"/" continuar no texto. */
  const dismissed = useRef<number | null>(null);
  /** "@" posto pelo próprio composer (habilidade que pede um item): o Escape com a busca vazia o retira. */
  const autoAt = useRef<number | null>(null);
  const listId = useId();
  const optionId = (n: number) => `${listId}-o${n}`;

  useEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setBoxWidth(Math.round(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // A altura do campo acompanha o texto até o limite do CSS, depois rola. Vazio, o campo fica numa linha mesmo com um
  // placeholder comprido (o `field-sizing` do Prompt Input mediria o placeholder inteiro). Roda antes da pintura.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    if (text) {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
      return;
    }
    const style = getComputedStyle(el);
    const px = (value: string) => parseFloat(value) || 0;
    const line = px(style.lineHeight) || px(style.fontSize) * 1.5;
    el.style.height = `${Math.max(line + px(style.paddingTop) + px(style.paddingBottom), px(style.minHeight))}px`;
  }, [text, boxWidth]);

  useEffect(() => {
    if (autoFocus) input.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // Arquivo novo na caixa (do "+", colado ou arrastado): o foco volta para o texto.
  const fileCount = files.length;
  const lastFileCount = useRef(fileCount);
  useEffect(() => {
    if (fileCount > lastFileCount.current) input.current?.focus({ preventScroll: true });
    lastFileCount.current = fileCount;
  }, [fileCount]);

  /** Lê o gatilho no texto antes do cursor. */
  const detect = (value: string, caret: number) => {
    const before = value.slice(0, caret);
    const mention = before.match(MENTION_TRIGGER);
    const slash = !mention && !skill ? before.match(SKILL_TRIGGER) : null;
    const found = mention ?? slash;
    if (!found) {
      dismissed.current = null;
      setPicker(null);
      return;
    }
    const query = found[1];
    const start = caret - query.length - 1;
    if (dismissed.current === start) return setPicker(null);
    if (mention && mentions.length >= MAX_MENTIONS) return setPicker(null);
    const kind = mention ? 'mention' : 'skill';
    const fresh = !picker || picker.kind !== kind || picker.start !== start;
    // "@" digitado à mão começa em "Tudo" (o filtro de tipo da habilidade anterior não fica).
    if (fresh && kind === 'mention') setMentionType(null);
    if (fresh || picker.query !== query) setActive(0);
    setPicker({ kind, query, start, end: caret });
  };

  // Busca dos itens do "@" (com espera curta e cancelamento da busca anterior).
  const mentionQuery = picker?.kind === 'mention' ? picker.query.trim() : null;
  useEffect(() => {
    if (mentionQuery === null) return;
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(
      () => {
        searchMentions(mentionQuery, mentionType, controller.signal)
          .then((items) =>
            setResults({
              query: mentionQuery,
              type: mentionType,
              items: items.filter((m) => !mentions.some((x) => x.type === m.type && x.id === m.id)),
            }),
          )
          .catch((e) => {
            if (!controller.signal.aborted)
              setResults({ query: mentionQuery, type: mentionType, items: [], error: errorMessage(e) });
          })
          .finally(() => {
            if (!controller.signal.aborted) setLoading(false);
          });
      },
      mentionQuery ? 160 : 0,
    );
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
    // `mentions` entra só para tirar da lista o que já foi citado.
  }, [mentionQuery, mentionType, mentions]);

  const skillOptions = useMemo(() => {
    if (picker?.kind !== 'skill') return [];
    const q = fold(picker.query);
    // O /analisar só aparece pelo nome (a descrição dele não entra na busca, para não sujar as outras).
    const deepOption = !q || fold(`${DEEP_SKILL.id} ${DEEP_SKILL.label}`).includes(q) ? [DEEP_SKILL] : [];
    return [
      ...deepOption,
      ...skills.filter((s) => !q || fold(`${s.id} ${s.label} ${s.description}`).includes(q)),
    ];
  }, [picker, skills]);

  const mentionOptions = useMemo(
    () => (picker?.kind === 'mention' && results && results.type === mentionType ? results.items : []),
    [picker?.kind, results, mentionType],
  );
  const mentionGroups = useMemo(() => {
    if (mentionType) return [[mentionType, mentionOptions] as const];
    const map = new Map<MentionType, ChatMention[]>();
    mentionOptions.forEach((m) => map.set(m.type, [...(map.get(m.type) ?? []), m]));
    return [...map];
  }, [mentionOptions, mentionType]);

  // Na ordem em que aparecem na lista (agrupadas), para as setas seguirem o desenho.
  const options: (ChatMention | ChatSkill)[] =
    picker?.kind === 'skill' ? skillOptions : mentionGroups.flatMap(([, list]) => list);
  const activeIndex = Math.min(active, Math.max(options.length - 1, 0));
  const searching =
    picker?.kind === 'mention' &&
    (loading || !results || results.type !== mentionType || results.query !== mentionQuery);

  const replaceRange = (start: number, end: number, insert: string) => {
    const next = text.slice(0, start) + insert + text.slice(end);
    setText(next);
    const caret = start + insert.length;
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(caret, caret);
    });
    return next;
  };

  const addMention = (m: ChatMention) =>
    setMentions((list) =>
      list.some((x) => x.type === m.type && x.id === m.id) ? list : [...list, m].slice(0, MAX_MENTIONS),
    );

  /** De onde tirar o "@busca" ou o "/habilidade" do texto (viram selos acima), sem deixar dois espaços seguidos. */
  const triggerStart = ({ start, end }: Picker) =>
    start > 0 && /\s/.test(text[start - 1]) && /^\s/.test(text.slice(end)) ? start - 1 : start;

  const chooseMention = (m: ChatMention) => {
    if (!picker) return;
    replaceRange(triggerStart(picker), picker.end, '');
    addMention(m);
    setPicker(null);
    autoAt.current = null;
  };

  /** Põe o gatilho ("@" ou "/") no cursor e abre a lista, como se a pessoa tivesse digitado. */
  const insertTrigger = (
    kind: 'mention' | 'skill',
    base = text,
    caret = input.current?.selectionStart ?? base.length,
  ) => {
    const needsSpace = caret > 0 && !/\s/.test(base[caret - 1]);
    const insert = `${needsSpace ? ' ' : ''}${kind === 'mention' ? '@' : '/'}`;
    setText(base.slice(0, caret) + insert + base.slice(caret));
    const at = caret + insert.length;
    dismissed.current = null;
    setPicker({ kind, query: '', start: at - 1, end: at });
    setActive(0);
    input.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => input.current?.setSelectionRange(at, at));
    return at - 1;
  };

  const openMentionFor = (type: MentionType | null, base = text, caret?: number) => {
    setMentionType(type);
    autoAt.current = insertTrigger('mention', base, caret);
  };

  const applySkill = (s: ChatSkill, base = text, caret?: number) => {
    setSkill(s);
    setPicker(null);
    if (s.mention && !mentions.some((m) => m.type === s.mention) && mentionTypes.includes(s.mention)) {
      openMentionFor(s.mention, base, caret ?? base.length);
    } else {
      requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    }
  };

  const chooseSkill = (s: ChatSkill) => {
    if (!picker) return;
    const start = triggerStart(picker);
    const next = text.slice(0, start) + text.slice(picker.end);
    setText(next);
    if (s.id === DEEP_SKILL.id) {
      setDeep(true);
      setPicker(null);
      requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
      return;
    }
    applySkill(s, next, start);
  };

  const choose = (option: ChatMention | ChatSkill | undefined) => {
    if (!option) return;
    if ('group' in option) chooseSkill(option);
    else chooseMention(option);
  };

  const closePicker = () => {
    if (!picker) return;
    if (!picker.query && autoAt.current === picker.start) {
      // "@" ou "/" que o próprio composer pôs: sai junto com a lista.
      replaceRange(picker.start, picker.end, '');
    } else {
      dismissed.current = picker.start;
    }
    autoAt.current = null;
    setPicker(null);
  };

  /** Só o "@" ou o "/" no campo (a lista fechou sem escolher): nunca vira mensagem (17/12/2026). */
  const onlyTrigger = /^[@/]$/.test(text.trim()) && !skill && files.length === 0;

  /** "Usar habilidade", no "+": abre a lista de quando se digita "/". Um "@" ou "/" sozinho no campo dá lugar ao novo. */
  const openSkills = () => {
    const [base, caret] = onlyTrigger ? ['', 0] : [text, undefined];
    autoAt.current = insertTrigger('skill', base, caret);
  };

  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');

  const { length } = text.trim();
  const tooLong = length > MAX_TEXT;
  /** O texto que não cabe na mensagem segue num arquivo de texto, de onde o modelo lê mais. */
  const attachText = () => {
    const file = new File([text.trim()], 'texto-colado.txt', { type: 'text/plain' });
    // Conferido antes de entrar: o texto só sai da caixa quando o arquivo cabe nela.
    const { error } = checkAttachments(
      files.map((f) => ({ size: f.file?.size ?? 0 })),
      [file],
    );
    if (error) {
      toast.error(error);
      return;
    }
    attachments.add([file]);
    setText('');
    setPicker(null);
  };

  const canSend = usable && !busy && !onlyTrigger && !tooLong && (length > 0 || !!skill || files.length > 0);
  /** O envio do Prompt Input (Enter ou o botão): devolve `false` quando não envia, e a caixa fica como está. */
  const submit = (message: PromptInputMessage) => {
    if (!canSend) return false;
    const stamp = Date.now();
    const content = message.text.trim();
    const command = DEEP_COMMAND.test(content);
    const sent = onSubmit({
      content: command ? content.replace(DEEP_COMMAND, '').trim() : content,
      mentions,
      skill,
      attachments: message.files.flatMap((f, n) =>
        f.file ? [toComposerAttachment(f.file, `${stamp}-${n}`)] : [],
      ),
      ...(deep || command ? { deep: true } : {}),
    });
    if (sent === false) return false;
    setMentions([]);
    setSkill(null);
    setDeep(false);
    setPicker(null);
    setMentionType(null);
    dismissed.current = null;
  };

  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus({ preventScroll: true }),
    applySkill: (s) => applySkill(s),
    openPicker: () => openMentionFor(null),
    restore: (value) => {
      setText([value.content, text].filter((part) => part.trim()).join('\n\n'));
      setMentions(value.mentions);
      mentions.forEach(addMention);
      setSkill(value.skill ?? skill);
      setDeep(!!value.deep || deep);
      if (value.attachments?.length) attachments.add(value.attachments.map((a) => a.file));
      // A lista aberta guarda a posição do "@" ou do "/" no texto, que mudou.
      setPicker(null);
    },
    prefill: ({ text: value, skill: s, mention }) => {
      const base = value ?? text;
      if (mention) addMention(mention);
      if (s) setSkill(s);
      setText(base);
      if (
        s?.mention &&
        mention?.type !== s.mention &&
        !mentions.some((m) => m.type === s.mention) &&
        mentionTypes.includes(s.mention)
      ) {
        openMentionFor(s.mention, base, base.length);
        return;
      }
      input.current?.focus({ preventScroll: true });
      requestAnimationFrame(() => input.current?.setSelectionRange(base.length, base.length));
    },
  }));

  // Roda antes do teclado do Prompt Input: o que for usado aqui (lista aberta, selos) não chega a ele.
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (picker) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (options.length)
          setActive((activeIndex + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
        return;
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        if (options.length) {
          e.preventDefault();
          choose(options[activeIndex]);
          return;
        }
        if (e.key === 'Tab') return;
        if (searching) {
          e.preventDefault();
          return;
        }
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePicker();
        return;
      }
    }
    // Enter com só o "@" ou o "/" e a lista fechada: reabre a lista em vez de enviar.
    if (e.key === 'Enter' && !e.shiftKey && onlyTrigger) {
      e.preventDefault();
      if (text.trim() === '@') openMentionFor(null, '', 0);
      else void insertTrigger('skill', '', 0);
      return;
    }
    if (e.key === 'Backspace' && !text && input.current?.selectionStart === 0 && (mentions.length || skill)) {
      // Campo vazio: o Backspace tira o último selo (o item citado e, depois, a habilidade); os anexos, só depois.
      e.preventDefault();
      if (mentions.length) setMentions((list) => list.slice(0, -1));
      else setSkill(null);
    }
  };

  // Indisponível, o campo vazio diz o motivo; com habilidade, vale a pergunta dela.
  const placeholder = !usable
    ? (unusableReason ?? `O ${name} não está disponível agora.`)
    : (skill?.placeholder ?? placeholderFor(name));

  let optionIndex = -1;
  const option = (content: ReactNode, value: ChatMention | ChatSkill, key: string) => {
    optionIndex += 1;
    const n = optionIndex;
    const selected = n === activeIndex;
    return (
      <li
        key={key}
        id={optionId(n)}
        role="option"
        aria-selected={selected}
        tabIndex={-1}
        className={cn(
          'flex min-h-(--menu-option-height) cursor-pointer items-center gap-2 rounded-(--menu-option-radius) text-xs',
          picker?.kind === 'skill' ? 'px-3 py-2' : 'px-3 py-1.5',
          selected ? 'bg-accent text-accent-foreground' : 'hover:bg-action-hover',
        )}
        // O foco fica no campo de texto: o clique escolhe sem tirá-lo de lá.
        onMouseDown={(e) => e.preventDefault()}
        onMouseMove={() => {
          if (!selected) setActive(n);
        }}
        onClick={() => choose(value)}
      >
        {content}
      </li>
    );
  };

  return (
    <div
      ref={root}
      className="relative"
      onDragOver={(e) => {
        if (hasFiles(e) && usable) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={() => setDragging(false)}
    >
      {picker && (
        <div className="captain-picker absolute inset-x-0 bottom-full z-30 mb-2 overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-md">
          {/* Sem a faixa de tipos (Tudo, Processos, Contatos…) desde 17/12/2026, a pedido do dono: a lista mostra todos. */}
          <ul
            id={listId}
            role="listbox"
            aria-label={picker.kind === 'mention' ? 'Itens do Orvya' : `Habilidades do ${name}`}
            className="m-0 max-h-[min(20rem,42dvh)] list-none overflow-y-auto p-2"
          >
            {/* Nome e descrição, sem ícone nem grupos, como a lista de habilidades do Jus IA (22/12/2026). */}
            {picker.kind === 'skill' &&
              skillOptions.map((s) =>
                option(
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{s.label}</span>
                    <span className="block text-xs text-muted-foreground">{s.description}</span>
                  </span>,
                  s,
                  s.id,
                ),
              )}
            {picker.kind === 'skill' && !skillOptions.length && (
              <li role="presentation" className="px-2 py-2 text-xs text-muted-foreground">
                Nenhuma habilidade com “{picker.query}”.
              </li>
            )}
            {picker.kind === 'mention' &&
              mentionGroups.map(([type, list]) => (
                <li key={type} role="presentation">
                  {!mentionType && (
                    <p className="m-0 px-2 pt-1.5 pb-0.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                      {MENTION_META[type].plural}
                    </p>
                  )}
                  <ul role="group" aria-label={MENTION_META[type].plural} className="m-0 list-none p-0">
                    {list.map((m) =>
                      option(
                        <>
                          <Icon name={mentionIcon(m.type)} aria-hidden className={PICKER_ICON} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">{m.label}</span>
                            {m.sublabel && (
                              <span className="block truncate text-[11px] leading-tight text-muted-foreground">
                                {m.sublabel}
                              </span>
                            )}
                          </span>
                        </>,
                        m,
                        `${m.type}:${m.id}`,
                      ),
                    )}
                  </ul>
                </li>
              ))}
            {picker.kind === 'mention' && !searching && !mentionOptions.length && (
              <li role="presentation" className="px-2 py-2 text-xs text-muted-foreground">
                {results?.error ??
                  (mentionQuery
                    ? `Nada encontrado com “${mentionQuery}”${mentionType ? ` em ${MENTION_META[mentionType].plural.toLowerCase()}` : ''}.`
                    : 'Digite para buscar no escritório.')}
              </li>
            )}
            {searching && !mentionOptions.length && (
              <li role="presentation" className="px-2 py-2 text-xs text-muted-foreground">
                Buscando…
              </li>
            )}
          </ul>
        </div>
      )}

      {/* A moldura (o InputGroup do Prompt Input) leva o foco e o arrastar na cor do Orvya IA; as medidas e
          o lugar do campo e dos botões (por data-composer-area) vêm de captain-assistant.css. */}
      <PromptInput
        accept={ATTACHMENT_ACCEPT}
        multiple
        onSubmit={submit}
        className="captain-composer"
        data-dragging={dragging || undefined}
      >
        {(files.length > 0 || skill || mentions.length > 0 || deep) && (
          <PromptInputHeader data-composer-area="header" className="gap-1.5 px-3 pt-2.5 pb-0">
            <PromptInputAttachments role="list" aria-label="Arquivos anexados" className="gap-1.5 p-0">
              {(file) => (
                <PromptInputAttachment role="listitem" data={file} icon={attachmentIcon(file.mediaType)} />
              )}
            </PromptInputAttachments>
            {(skill || mentions.length > 0) && (
              <div className="flex flex-wrap gap-1.5" aria-label="Itens da mensagem">
                {skill && (
                  <Chip
                    icon={skillIcon(skill.id)}
                    label={`/${skill.label}`}
                    tone="captain"
                    onRemove={() => setSkill(null)}
                    removeLabel={`Tirar a habilidade ${skill.label}`}
                  />
                )}
                {mentions.map((m) => (
                  <Chip
                    key={`${m.type}:${m.id}`}
                    icon={mentionIcon(m.type)}
                    label={m.label}
                    title={`${MENTION_META[m.type].label}${m.sublabel ? ` · ${m.sublabel}` : ''}`}
                    onRemove={() => setMentions((list) => list.filter((x) => x !== m))}
                    removeLabel={`Tirar ${m.label}`}
                  />
                ))}
              </div>
            )}
            {/* Análise profunda: ligada no "+" ou por /analisar, vale para a próxima mensagem; o clique desliga. */}
            {deep && (
              <button
                type="button"
                aria-pressed
                title="Desligar a análise profunda"
                onClick={() => {
                  setDeep(false);
                  input.current?.focus({ preventScroll: true });
                }}
                className="captain-chip captain-deep"
              >
                <Icon name="layer-group" size="xs" aria-hidden />
                Análise profunda
                <Icon name="times" size="xs" aria-hidden />
              </button>
            )}
          </PromptInputHeader>
        )}
        <PromptInputBody>
          <PromptInputTextarea
            ref={input}
            rows={1}
            aria-label={`Mensagem para o ${name}`}
            aria-autocomplete="list"
            aria-controls={picker ? listId : undefined}
            aria-activedescendant={picker && options.length ? optionId(activeIndex) : undefined}
            placeholder={placeholder}
            disabled={!usable}
            aria-invalid={tooLong || undefined}
            onChange={(e) => detect(e.target.value, e.target.selectionStart ?? e.target.value.length)}
            onSelect={(e) => {
              const el = e.currentTarget;
              if (el.selectionStart === el.selectionEnd) detect(el.value, el.selectionStart);
            }}
            onBlur={(e) => {
              if (!root.current?.contains(e.relatedTarget as Node | null)) setPicker(null);
            }}
            onKeyDown={onKeyDown}
            data-composer-area="input"
            className="max-h-60 disabled:cursor-not-allowed"
          />
          <span className="sr-only">{HINTS}</span>
        </PromptInputBody>
        <PromptInputTools data-composer-area="tools">
          <MoreOptions
            disabled={!usable}
            items={[
              {
                label: 'Anexar imagem ou arquivo',
                icon: <Icon name="paperclip" aria-hidden />,
                disabled: files.length >= MAX_ATTACHMENTS,
                onClick: attachments.openFileDialog,
              },
              ...sources.map((source) => ({
                label: source.label,
                icon: source.icon,
                disabled: files.length >= MAX_ATTACHMENTS,
                onClick: () =>
                  void source
                    .pick({ multiple: true, accept: ATTACHMENT_ACCEPT })
                    .then((picked) => picked.length && attachments.add(picked)),
              })),
              {
                label: 'Escolher processo ou cliente',
                icon: <Icon name={APP_NAV_ICONS.matters} aria-hidden />,
                disabled: mentions.length >= MAX_MENTIONS,
                onClick: () => openMentionFor(null),
              },
              {
                label: 'Usar habilidade',
                icon: <Icon name="bolt" aria-hidden />,
                disabled: !!skill,
                onClick: openSkills,
              },
              {
                label: 'Análise profunda',
                icon: <Icon name={deep ? 'check' : 'layer-group'} aria-hidden />,
                onClick: () => {
                  setDeep((v) => !v);
                  input.current?.focus({ preventScroll: true });
                },
              },
              { separator: true, hidden: !onNewChat },
              {
                label: 'Nova conversa',
                icon: <Icon name="pen-to-square" aria-hidden />,
                hidden: !onNewChat,
                onClick: onNewChat,
              },
            ]}
          />
        </PromptInputTools>
        <div data-composer-area="submit" className="flex items-center">
          <PromptInputSubmit onStop={busy ? onStop : undefined} disabled={!canSend} size="icon-xs" />
        </div>
      </PromptInput>
      {tooLong && usable && (
        <p role="status" className="m-0 px-1 pt-1.5 text-xs text-destructive">
          {`O texto tem ${length.toLocaleString('pt-BR')} caracteres; o limite é ${MAX_TEXT.toLocaleString('pt-BR')}. `}
          {length <= MAX_TEXT_FILE_CHARS && files.length < MAX_ATTACHMENTS ? (
            <Button variant="link" size="inline" className="text-xs" onClick={attachText}>
              Transformar em anexo
            </Button>
          ) : (
            'Envie em partes ou anexe em PDF.'
          )}
        </p>
      )}
    </div>
  );
});

/** O "+": anexar e as outras opções, no menu suspenso padrão do app (Dropdown, 22/12/2026). */
function MoreOptions({ disabled, items }: { disabled: boolean; items: MenuItem[] }) {
  return (
    <Dropdown
      trigger={(p) => (
        <PromptInputButton
          {...p}
          aria-label="Mais opções"
          title="Mais opções"
          size="icon-xs"
          disabled={disabled}
        >
          <Icon name="plus" aria-hidden />
        </PromptInputButton>
      )}
      items={items}
    />
  );
}

function Chip({
  icon,
  label,
  title,
  tone,
  onRemove,
  removeLabel,
}: {
  icon: IconName;
  label: string;
  title?: string;
  tone?: 'captain';
  onRemove: () => void;
  removeLabel: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-control-sm border py-0.5 pr-1 pl-2 text-xs',
        tone === 'captain' ? 'captain-chip font-medium' : 'border-border bg-muted text-foreground',
      )}
    >
      <Icon name={icon} size="xs" aria-hidden />
      <span className="max-w-56 truncate">{label}</span>
      <button
        type="button"
        aria-label={removeLabel}
        onClick={onRemove}
        className="flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-action-hover hover:text-foreground"
      >
        <Icon name="times" size="xs" aria-hidden />
      </button>
    </span>
  );
}
