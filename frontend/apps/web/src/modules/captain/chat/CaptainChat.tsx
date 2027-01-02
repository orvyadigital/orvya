import {
  Fragment,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Banner,
  Button,
  Dropdown,
  EmptyState,
  Icon,
  IconButton,
  SearchBox,
  Skeleton,
  isAbortError,
  useConfirm,
  useToast,
  type IconName,
  type MenuItem,
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { sidebarNavigationItemClass } from '@orvya/ui/shadcn/sidebar';
import { BetaBadge } from '@/components/BetaBadge';
import { ApiError, api, errorMessage, reasonMessage } from '@/lib/api';
import { useMe, usePerms } from '@/lib/auth';
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
  type ConversationContext,
} from '@/components/ai-elements/conversation';
import {
  CAPTAIN_CONFIG_SECTIONS,
  KNOWLEDGE_SECTIONS,
  captainConfigHref,
} from '@/modules/captain/configLinks';
import { STATUS_KEY, formatCredits, useCaptainFeature, useCaptainStatus } from '../api';
import type { CaptainMode, CaptainRequest, CaptainRequestEnvelope } from '../assistant/CaptainAssistant';
import { usePageSuggestions } from '../assistant/suggestions';
import type { PageContext } from '../assistant/pageContext';
import { Glyph, type BreezeGlyphName } from '../assistant/glyphs';
import { AssistantLogo, useAssistantBrand } from '../brand';
import { CHATGPT_PATH } from '../chatgpt/api';
import { ChatgptIcon } from '../chatgpt/ChatgptIcon';
import { EdgeResizer, storedWidth } from '../EdgeResizer';
import type { KnowledgePlace } from '../knowledge/KnowledgePage';
import { ConversationItem, PinnedMark, TitleTip } from './ConversationRow';
import {
  CHAT_KEYS,
  MENTION_META,
  markProposal,
  streamChat,
  stopChat,
  streamDecision,
  useChat,
  useChatConfig,
  useChats,
  type ChatMessage,
  type ChatSkill,
  type ChatSummary,
  type MentionType,
  type SendBody,
  type StreamHandlers,
} from './api';
import { Composer, skillIcon, type ComposerHandle, type ComposerSubmit } from './Composer';
import { attachmentFile } from './attachments';
import { DocumentPanel } from './DocumentPanel';
import { DocumentsView } from './DocumentsView';
import { AssistantMessage, UserMessage } from './MessageView';
import type { ToolPart } from './steps';
import { keepQuestion, onKeptQuestion, takeQuestion } from './returned';
import { PanelContext, documentContent, documentKey, type DocumentLike, type PanelContent } from './panel';
import {
  WRITING,
  advance,
  dayLabel,
  followProgress,
  phaseOf,
  startProgress,
  type Progress,
} from './progress';
import { useIaName } from '@/modules/captain/brand';

const KnowledgeHub = lazy(() => import('../knowledge/KnowledgeHub'));

/** Mensagens do Orvya IA montadas na tela (ainda chegando, ou interrompidas antes de o servidor mandar a versão gravada). */
const LOCAL_ASSISTANT = 'captain-local-';
/** Mensagem que só existe nesta tela: a resposta sem a versão gravada ou a pergunta ainda sem a dela. */
const isLocal = ({ id }: ChatMessage) => id.startsWith(LOCAL_ASSISTANT) || id.startsWith('local-');
const NO_CONNECTION = 'Sem conexão com o Orvya. Confira a internet e tente de novo.';
const RETURNED = 'A pergunta voltou para a caixa da conversa dela.';
/**
 * Coluna do chat, nas medidas do Operador da Intercom (02/01/2027, pedido do dono). No painel, a largura toda com 16 px de
 * respiro; na tela cheia, 672 px de texto no meio da área e a caixa um pouco mais larga (706 px).
 */
const PANEL_COLUMN = 'w-full px-4';
const FULL_COLUMN = 'mx-auto w-full max-w-[720px] px-6 max-md:px-4';
const FULL_BOX = 'mx-auto w-full max-w-[754px] px-6 max-md:px-4';
/** Largura do menu da tela cheia do Orvya IA, ajustável arrastando a linha da direita (17/12/2026, pedido do dono). */
const navWidthStore = storedWidth('orvya.captain.nav.width', { min: 220, max: 440, standard: 240 });

/** O que ocupa o corpo do painel: a conversa, o histórico, as habilidades, os documentos criados ou, para
 * administradores, a base de conhecimento. */
type Pane = 'chat' | 'history' | 'skills' | 'documents' | 'knowledge';
/** Conversa sendo renomeada e onde (na lista ou no cabeçalho): um campo só, para o foco não pular entre dois. */
type Renaming = { id: string; at: 'list' | 'header' } | null;

type RunRequest =
  | { kind: 'send'; body: SendBody }
  | { kind: 'decide'; messageId: string; decisions: { callId: string; approved: boolean }[] };

/** Cartões de confirmação ainda sem resposta passam a "sem confirmação" (a pessoa seguiu a conversa). */
function skipApprovals(m: ChatMessage): ChatMessage {
  if (!m.parts.some((p) => p.type === 'tool' && p.approval?.state === 'requested')) return m;
  return {
    ...m,
    parts: m.parts.map((p) =>
      p.type === 'tool' && p.approval?.state === 'requested'
        ? { ...p, summary: 'Não confirmada', approval: { ...p.approval, state: 'skipped' } }
        : p,
    ),
  };
}
/** Botões só de ícone do topo, como os do chat do WhatsApp (styles/whatsapp.css). */
const TOOL = 'no-fill wa-head-button';
/** E os pequenos, nas linhas das conversas. */
const ROW_TOOL = 'no-fill wa-mini-button';

/** Atalhos da conversa nova, depois das sugestões da página: a habilidade e o título do cartão. */
const SHORTCUTS: { id: string; title: string }[] = [
  { id: 'resumo', title: 'Resumir um processo' },
  { id: 'minuta', title: 'Redigir uma petição, notificação ou contrato' },
  { id: 'prazo', title: 'Calcular um prazo' },
  { id: 'cliente', title: 'Ver o panorama de um cliente' },
  { id: 'pesquisa', title: 'Pesquisar jurisprudência e lei em sites oficiais' },
];
/** Cartões de sugestão na conversa nova: cinco na tela cheia e três nos painéis. */
const SUGGESTIONS_SHOWN = { full: 5, panel: 3 };
/** Habilidades que funcionam sem texto nem item: a sugestão já envia. */
const INSTANT = new Set(['agenda', 'publicacoes', 'financeiro']);

interface Thread {
  id: string | null;
  chat: ChatSummary | null;
  messages: ChatMessage[];
}

const DAY = 86_400_000;

/** Fixadas e depois por data da última mensagem (a lista do servidor já vem nessa ordem). */
function groupChats(chats: ChatSummary[]) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const groups: { label: string; chats: ChatSummary[] }[] = [];
  for (const chat of chats) {
    const at = new Date(chat.lastMessageAt ?? chat.createdAt ?? 0).getTime();
    const label = chat.pinned
      ? 'Fixadas'
      : at >= today
        ? 'Hoje'
        : at >= today - DAY
          ? 'Ontem'
          : at >= today - 7 * DAY
            ? 'Últimos 7 dias'
            : at >= today - 30 * DAY
              ? 'Últimos 30 dias'
              : 'Mais antigas';
    const group = groups.find((g) => g.label === label);
    if (group) group.chats.push(chat);
    else groups.push({ label, chats: [chat] });
  }
  return groups;
}

export interface CaptainChatProps {
  mode: CaptainMode;
  /** O chat está à vista (o painel fechado mantém a conversa montada, fora da tela). */
  shown: boolean;
  chatId: string | null;
  onChatId: (id: string | null, opts?: { replace?: boolean }) => void;
  request: CaptainRequestEnvelope | null;
  onRequestDone: () => void;
  /** A página aberta na tela agora, mandada com cada mensagem; nula quando não há. */
  getPage: () => PageContext | null;
  focusKey: number;
  /** O painel se abriu sozinho (Início das contas novas): a caixa não toma o foco da página. */
  quiet?: boolean;
  onMode: (mode: CaptainMode) => void;
  onClose: () => void;
}

/**
 * Chat do Orvya IA no layout do Operador da Intercom (02/01/2027, pedido do dono), nas cores do Orvya, com as respostas no
 * formato do Jus IA (22/12/2026): a mesma conversa na barra lateral, na janela flutuante e na tela cheia (assistant/CaptainAssistant.tsx escolhe a moldura). O Orvya IA consulta o escritório com as permissões de
 * quem pergunta (processos, contatos, atividades, documentos, publicações e financeiro), calcula prazos no servidor e
 * propõe o que criar — prazo, tarefa, audiência, evento ou minuta —, sempre para a pessoa conferir e salvar. "@" cita um
 * item do Orvya e "/" escolhe uma habilidade.
 */
export default function CaptainChat({
  mode,
  shown,
  chatId: currentChat,
  onChatId,
  request,
  onRequestDone,
  getPage,
  focusKey,
  quiet = false,
  onMode,
  onClose,
}: CaptainChatProps) {
  const ia = useIaName();
  const chatId = currentChat ?? undefined;
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const me = useMe();
  const perms = usePerms();
  const status = useCaptainStatus();
  const feature = useCaptainFeature('copilot');
  const brand = useAssistantBrand();
  const chatgpt = !!status.data?.chatgptEnabled;
  const config = useChatConfig();
  const composer = useRef<ComposerHandle>(null);

  const threadRef = useRef<Thread>({ id: chatId ?? null, chat: null, messages: [] });
  const [thread, setThreadState] = useState<Thread>(threadRef.current);
  const setThread = useCallback((next: (t: Thread) => Thread) => {
    threadRef.current = next(threadRef.current);
    setThreadState(threadRef.current);
  }, []);

  const [busy, setBusy] = useState(false);
  const detail = useChat(chatId, !busy);
  /** Resposta em curso só no servidor: a pessoa fechou ou trocou de conversa no meio e voltou. */
  const following = !busy && thread.messages.some((m) => m.status === 'STREAMING');
  const answering = busy || following;
  const [announce, setAnnounce] = useState('');
  const [restoreValue, setRestoreValue] = useState<ComposerSubmit | null>(null);
  const stream = useRef<AbortController | null>(null);
  /** A leitura cuja resposta o servidor já começou: antes disso não há o que parar lá. */
  const begun = useRef<AbortController | null>(null);
  /** Parar pedido antes de o servidor começar: vale assim que ele começar. */
  const stopWanted = useRef<AbortController | null>(null);
  /** Pedido que o servidor ainda não confirmou: se falhar, a tela volta às mensagens de antes, e a pergunta, à caixa. */
  const unsent = useRef<{ before: ChatMessage[]; question?: ComposerSubmit } | null>(null);
  const streamingId = useRef('');
  const pendingText = useRef('');
  const frame = useRef(0);
  const toolIndex = useRef(new Map<number, number>());
  const syncTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Etapas da resposta em curso (progress.ts), mostradas no fim dela com o tempo de cada uma. */
  const progressRef = useRef<Progress | null>(null);
  const [progress, setProgressState] = useState<Progress | null>(null);
  const setProgress = useCallback((next: Progress | null) => {
    progressRef.current = next;
    setProgressState(next);
  }, []);
  const step = useCallback(
    (label: string) => {
      const current = progressRef.current;
      if (!current) return;
      const next = advance(current, label);
      if (next !== current) setProgress(next);
    },
    [setProgress],
  );

  const [pane, setPane] = useState<Pane>('chat');
  /** Parte aberta da base de conhecimento; nula nas Fontes. */
  const [part, setPart] = useState<KnowledgePlace | null>(null);
  /** Menu de conversas da tela cheia, aberto ou recolhido pelo botão do topo. */
  const [navOpen, setNavOpen] = useState(true);
  const [navWidth, setNavWidth] = useState(navWidthStore.read);
  const [navResizing, setNavResizing] = useState(false);
  const { pathname } = useLocation();
  const root = useRef<HTMLDivElement>(null);
  /** Documento pronto ou fontes abertos ao lado do chat (DocumentPanel). */
  const [panel, setPanel] = useState<{ content: PanelContent; clicked: boolean } | null>(null);
  /** Documentos salvos nesta tela, pelo arquivo ou pela minuta. */
  const [savedDocs, setSavedDocs] = useState<Record<string, string>>({});
  /** Como estava o menu da tela cheia antes de o documento abrir: volta assim ao fechar. */
  const navBefore = useRef<boolean | null>(null);
  const latest = useRef({ mode, navOpen });
  latest.current = { mode, navOpen };
  const openPanel = useCallback((content: PanelContent, clicked = true) => {
    // Na tela cheia, o menu recolhe para dar lugar ao documento.
    if (latest.current.mode === 'full' && navBefore.current === null) {
      navBefore.current = latest.current.navOpen;
      setNavOpen(false);
    }
    setPanel({ content, clicked });
  }, []);
  const closePanel = useCallback(() => {
    if (navBefore.current !== null) setNavOpen(navBefore.current);
    navBefore.current = null;
    setPanel(null);
  }, []);
  // Na barra lateral e na flutuante, o documento cobre a página: mudar de página o fecha (trocar de moldura, não).
  const place = useRef({ mode, pathname });
  useEffect(() => {
    const before = place.current;
    place.current = { mode, pathname };
    if (before.mode === mode && mode !== 'full' && before.pathname !== pathname) closePanel();
  }, [mode, pathname, closePanel]);
  const openKey = panel?.content.key ?? null;
  const panelApi = useMemo(
    () => ({ openKey, open: (content: PanelContent) => openPanel(content), saved: savedDocs }),
    [openKey, openPanel, savedDocs],
  );
  /** Lista dos documentos da conversa, à direita na tela cheia. */
  const [docsOpen, setDocsOpen] = useState(false);
  /** Termo da busca nas conversas guardadas: o campo do menu da tela cheia e o do histórico. */
  const [search, setSearch] = useState('');
  const [renaming, setRenaming] = useState<Renaming>(null);
  const chats = useChats(search);
  // Sugestões da página aberta por trás do painel (processo, contato, publicações…); nas demais, as gerais.
  const pageSuggestions = usePageSuggestions();

  // A conversa acompanha o fim enquanto a resposta chega e para quando a pessoa sobe para ler (Conversation do AI
  // Elements); `view` recomeça a rolagem a cada troca de conversa.
  const conversation = useRef<ConversationContext>(null);
  const [convKey, setConvKey] = useState(0);

  const skills = useMemo(() => config.data?.skills ?? [], [config.data]);
  /** Conversa nova, ainda sem mensagens: saudação, a caixa no meio e as sugestões embaixo dela. */
  const empty = !chatId && thread.messages.length === 0;
  const mentionTypes = useMemo<MentionType[]>(() => config.data?.mentionTypes ?? [], [config.data]);

  // ---------- conversa em curso ----------

  const patchAssistant = useCallback(
    (fn: (m: ChatMessage) => ChatMessage) => {
      setThread((t) => ({
        ...t,
        messages: t.messages.map((m) => (m.id === streamingId.current ? fn(m) : m)),
      }));
    },
    [setThread],
  );
  /** Guarda o que chegou de uma consulta ou alteração na parte dela. */
  const patchTool = (index: number, patch: Partial<ToolPart>) =>
    patchAssistant((m) => {
      const at = toolIndex.current.get(index);
      const part = at === undefined ? undefined : m.parts[at];
      if (at === undefined || part?.type !== 'tool') return m;
      const parts = [...m.parts];
      parts[at] = { ...part, ...patch };
      return { ...m, parts };
    });

  const flushText = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    const chunk = pendingText.current;
    if (!chunk) return;
    pendingText.current = '';
    patchAssistant((m) => {
      const parts = [...m.parts];
      const last = parts.at(-1);
      if (last?.type === 'text') parts[parts.length - 1] = { ...last, text: last.text + chunk };
      else parts.push({ type: 'text', text: chunk.replace(/^\n+/, '') });
      return { ...m, parts };
    });
  }, [patchAssistant]);

  /** Depois de parar ou cair, relê a conversa gravada (o servidor guarda a resposta até onde chegou). */
  const scheduleSync = useCallback(
    (delay = 1200) => {
      clearTimeout(syncTimer.current);
      syncTimer.current = setTimeout(() => {
        const id = threadRef.current.id;
        if (id && !stream.current) void qc.invalidateQueries({ queryKey: CHAT_KEYS.detail(id) });
        void qc.invalidateQueries({ queryKey: CHAT_KEYS.lists });
      }, delay);
    },
    [qc],
  );

  /** Tira da tela a resposta em curso, sem falar com o servidor. */
  const release = useCallback(() => {
    stream.current = null;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    pendingText.current = '';
    setBusy(false);
    setProgress(null);
    setAnnounce('');
  }, [setProgress]);

  /**
   * O pedido não chegou ao servidor: a tela volta a como estava, com os cartões à espera da pessoa e a resposta que seria
   * refeita, e a pergunta volta à caixa. Se ela ficasse, "Tentar de novo" refaria a pergunta anterior, a última que o
   * servidor conhece, e apagaria a resposta dela.
   */
  const giveBack = useCallback(() => {
    const request = unsent.current;
    if (!request) return false;
    unsent.current = null;
    setThread((t) => ({ ...t, messages: request.before }));
    if (request.question) setRestoreValue(request.question);
    return true;
  }, [setThread]);

  /** Encerra a resposta: pede ao servidor para parar (ele guarda até onde chegou) e fecha a leitura. */
  const halt = useCallback(
    (controller: AbortController) => {
      const id = threadRef.current.id;
      const answer = streamingId.current;
      flushText();
      release();
      // A API 2.14.0 e anteriores param quando a leitura fecha; o pedido de parar lá não existe.
      if (id && begun.current === controller) void stopChat(id).catch(() => undefined);
      controller.abort();
      if (begun.current !== controller) giveBack();
      setThread((t) => ({
        ...t,
        messages: t.messages.map((m) =>
          m.id === answer && m.status === 'STREAMING' ? { ...m, status: 'STOPPED' as const } : m,
        ),
      }));
      scheduleSync();
    },
    [flushText, giveBack, release, scheduleSync, setThread],
  );

  /** O botão Parar (e o Escape). */
  const stop = useCallback(() => {
    const controller = stream.current;
    if (controller) {
      if (begun.current === controller) return halt(controller);
      stopWanted.current = controller;
      // Sem começo em 3 s (servidor fora do ar), só fecha a leitura.
      setTimeout(() => {
        if (stream.current === controller) halt(controller);
      }, 3000);
      return;
    }
    const id = threadRef.current.id;
    if (!id || !threadRef.current.messages.some((m) => m.status === 'STREAMING')) return;
    setThread((t) => ({
      ...t,
      messages: t.messages.map((m) => (m.status === 'STREAMING' ? { ...m, status: 'STOPPED' as const } : m)),
    }));
    void stopChat(id)
      .catch((e) => toast.error(errorMessage(e)))
      .finally(() => scheduleSync(0));
  }, [halt, scheduleSync, setThread, toast]);

  /** Deixa a resposta em curso seguir em segundo plano: a tela larga dela, e o servidor vai até o fim e a guarda. */
  const detach = useCallback(() => {
    if (!stream.current) return;
    const id = threadRef.current.id;
    release();
    if (id) void qc.invalidateQueries({ queryKey: CHAT_KEYS.detail(id) });
  }, [qc, release]);

  useEffect(
    () => () => {
      detach();
      clearTimeout(syncTimer.current);
    },
    [detach],
  );

  // A resposta acompanhada pelo servidor terminou: a lista e o saldo de créditos mudaram.
  const wasFollowing = useRef(false);
  useEffect(() => {
    if (wasFollowing.current && !following && !busy) {
      setAnnounce('Resposta pronta.');
      void qc.invalidateQueries({ queryKey: CHAT_KEYS.lists });
      void qc.invalidateQueries({ queryKey: STATUS_KEY });
    }
    wasFollowing.current = following;
  }, [following, busy, qc]);

  /** Recomeça a tela em outra conversa (ou numa nova): a resposta em curso segue em segundo plano. */
  const resetThread = useCallback(
    (id: string | null) => {
      detach();
      setConvKey((v) => v + 1);
      setRenaming(null);
      setThread(() => ({ id, chat: null, messages: [] }));
      setPane('chat');
      closePanel();
    },
    [closePanel, detach, setThread],
  );

  // Trocou de conversa (histórico, recentes, voltar do navegador, nova conversa): a tela recomeça.
  useEffect(() => {
    if ((chatId ?? null) === threadRef.current.id) return;
    resetThread(chatId ?? null);
  }, [chatId, resetThread]);

  // Conversa gravada: entra na tela quando chega (nunca no meio de uma resposta). Se o servidor ainda não gravou a
  // resposta interrompida, a da tela fica no fim até a próxima leitura.
  useEffect(() => {
    const data = detail.data;
    if (!data || data.chat.id !== threadRef.current.id || stream.current) return;
    const tail = threadRef.current.messages.at(-1);
    const keep =
      tail?.id.startsWith(LOCAL_ASSISTANT) &&
      tail.status !== 'STREAMING' &&
      data.messages.at(-1)?.role === 'USER';
    setThread(() => ({
      id: data.chat.id,
      chat: data.chat,
      messages: keep && tail ? [...data.messages, tail] : data.messages,
    }));
  }, [detail.data, setThread]);

  // Envio que falhou antes de começar: o texto volta para a caixa que estiver na tela.
  useEffect(() => {
    if (!restoreValue || !composer.current) return;
    composer.current.restore(restoreValue);
    setRestoreValue(null);
  }, [restoreValue]);

  // Recusada com a pessoa em outra conversa: o texto espera e volta para a caixa quando a conversa dela estiver na tela.
  const questionKey = (id: string | null) => `${me.tenant?.id ?? ''}:${me.user.id}:${id ?? 'nova'}`;
  const [, recheck] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onKeptQuestion(recheck), []);
  useEffect(() => {
    if (!composer.current || thread.id !== (chatId ?? null)) return;
    const question = takeQuestion(questionKey(thread.id));
    if (!question) return;
    composer.current.restore(question);
    recheck();
  });

  /**
   * Manda a pergunta (`send`) ou a resposta da pessoa aos cartões de confirmação de uma resposta (`decide`) e lê o que
   * o Orvya IA responde. Na decisão, a mesma resposta continua: as partes já na tela mantêm a posição.
   */
  const run = async (request: RunRequest, optimistic: ChatMessage | null, restore?: ComposerSubmit) => {
    detach();
    const controller = new AbortController();
    stream.current = controller;
    /** Esta tela ainda acompanha a resposta (a pessoa não parou, não trocou de conversa nem saiu). */
    const attached = () => stream.current === controller;
    const begin = () => {
      begun.current = controller;
      if (stopWanted.current === controller) halt(controller);
    };
    /** Conversa da resposta, para reler ao terminar mesmo que a tela já esteja em outra. */
    let answered = threadRef.current.id;
    const box = questionKey(threadRef.current.id);
    const before = threadRef.current.messages;
    unsent.current = request.kind === 'send' ? { before, question: restore } : null;
    toolIndex.current = new Map();
    pendingText.current = '';
    void conversation.current?.scrollToBottom();
    setBusy(true);
    setAnnounce('Respondendo…');
    setProgress(
      startProgress(
        request.kind === 'send'
          ? 'Entendendo o pedido'
          : request.decisions.some((d) => d.approved)
            ? 'Gravando o que você autorizou'
            : 'Retomando a resposta',
      ),
    );
    const body = request.kind === 'send' ? request.body : null;
    const previous =
      request.kind === 'decide'
        ? threadRef.current.messages.find((m) => m.id === request.messageId)
        : undefined;
    if (request.kind === 'decide') {
      if (!previous) {
        stream.current = null;
        setBusy(false);
        setProgress(null);
        return;
      }
      streamingId.current = previous.id;
      previous.parts.forEach((_, i) => toolIndex.current.set(i, i));
      patchAssistant((m) => ({ ...m, status: 'STREAMING', error: null }));
    } else {
      streamingId.current = `${LOCAL_ASSISTANT}${Date.now()}`;
      const assistant: ChatMessage = {
        id: streamingId.current,
        role: 'ASSISTANT',
        content: '',
        parts: [],
        mentions: [],
        skill: null,
        proposals: [],
        status: 'STREAMING',
        error: null,
        createdAt: new Date().toISOString(),
      };
      const kept = body?.regenerate && before.at(-1)?.role === 'ASSISTANT' ? before.slice(0, -1) : before;
      // Seguir a conversa descarta as confirmações sem resposta (o servidor faz o mesmo): nada delas é gravado.
      setThread((t) => ({
        ...t,
        messages: [...kept.map(skipApprovals), ...(optimistic ? [optimistic] : []), assistant],
      }));
    }
    let started = false;
    let finished = false;
    let wrote = false;
    try {
      const handlers: StreamHandlers = {
        onStart: ({ chat, message }) => {
          started = true;
          answered = chat?.id ?? answered;
          if (!attached()) {
            void qc.invalidateQueries({ queryKey: CHAT_KEYS.lists });
            return;
          }
          unsent.current = null;
          setThread((t) => ({
            ...t,
            id: chat?.id ?? t.id,
            chat: chat ?? t.chat,
            // A miniatura local das imagens continua na mensagem gravada (o servidor não devolve o arquivo).
            messages: optimistic
              ? t.messages.map((m) =>
                  m.id === optimistic.id
                    ? {
                        ...message,
                        parts: message.parts.map((p, i) =>
                          p.type === 'attachment' && optimistic.parts[i]?.type === 'attachment'
                            ? {
                                ...p,
                                preview: (optimistic.parts[i] as { preview?: string | null }).preview ?? null,
                              }
                            : p,
                        ),
                      }
                    : m,
                )
              : t.messages,
          }));
          if (chat && body && !body.chatId) onChatId(chat.id, { replace: true });
          void qc.invalidateQueries({ queryKey: CHAT_KEYS.lists });
          begin();
        },
        onText: (text) => {
          if (!attached()) return;
          step(WRITING);
          pendingText.current += text;
          if (!frame.current) frame.current = requestAnimationFrame(flushText);
        },
        onTool: (e) => {
          if (!attached()) return;
          flushText();
          step(phaseOf(e.name, e.label));
          patchAssistant((m) => {
            const parts = [
              ...m.parts,
              { type: 'tool' as const, name: e.name, label: e.label, summary: null },
            ];
            toolIndex.current.set(e.index, parts.length - 1);
            return { ...m, parts };
          });
        },
        onToolDone: (e) => {
          if (!attached()) return;
          flushText();
          patchTool(e.index, { summary: e.summary });
        },
        onProposal: (proposal) => {
          if (!attached()) return;
          patchAssistant((m) => ({ ...m, proposals: [...m.proposals, proposal] }));
          // Documento pronto na tela cheia: já abre ao lado da conversa, sem tirar o foco da caixa. Nas outras molduras ele
          // cobriria a página em uso: abre no clique.
          if (
            (proposal.type === 'FILE' || proposal.type === 'DOCUMENT') &&
            latest.current.mode === 'full' &&
            window.innerWidth >= 1200
          )
            openPanel(documentContent(proposal), false);
        },
        onApproval: (e) => {
          if (e.approval.state === 'done') wrote = true;
          if (!attached()) return;
          flushText();
          patchTool(e.index, { summary: e.summary, approval: e.approval });
          // Na decisão não há `start`: o primeiro cartão gravado marca o começo.
          if (begun.current !== controller) begin();
        },
        onDone: ({ message, chat }) => {
          finished = true;
          if (!attached()) return;
          flushText();
          patchAssistant(() => message);
          if (chat) setThread((t) => ({ ...t, chat }));
        },
        onChat: ({ chat }) => {
          if (threadRef.current.id === chat.id) setThread((t) => ({ ...t, chat }));
          void qc.invalidateQueries({ queryKey: CHAT_KEYS.lists });
        },
        onError: ({ message, assistant: saved }) => {
          finished = true;
          if (!attached()) return;
          flushText();
          if (saved) patchAssistant(() => saved);
          else patchAssistant((m) => ({ ...m, status: 'FAILED', error: message }));
        },
      };
      if (request.kind === 'send') await streamChat(request.body, handlers, controller.signal);
      else await streamDecision(request.messageId, request.decisions, handlers, controller.signal);
      if (!finished && !started && attached() && giveBack()) {
        toast.error(NO_CONNECTION);
        scheduleSync(300);
      } else if (!finished && attached()) {
        flushText();
        patchAssistant((m) => ({
          ...m,
          status: 'FAILED',
          error: 'A resposta foi interrompida antes do fim. Tente de novo.',
        }));
        scheduleSync();
      } else if (!finished && !started && restore && !attached() && !controller.signal.aborted) {
        keepQuestion(box, restore);
        toast.error(NO_CONNECTION, { description: RETURNED });
      }
    } catch (e) {
      if (attached()) flushText();
      if (!attached() || isAbortError(e)) {
        // Parada pela pessoa (`halt` já mostrou) ou em segundo plano: o servidor guarda a resposta.
        // Em segundo plano e recusada antes de começar (teto do mês, Orvya IA indisponível): ninguém mais avisaria.
        if (!started && !isAbortError(e) && (e instanceof ApiError || restore)) {
          if (restore) keepQuestion(box, restore);
          toast.error(
            e instanceof ApiError ? reasonMessage(e) : 'Sem conexão: sua pergunta pode não ter sido enviada.',
            restore ? { description: RETURNED } : undefined,
          );
        }
      } else if (previous && (e instanceof ApiError || begun.current !== controller)) {
        // A decisão não foi aceita (já respondida, expirada, Orvya IA indisponível) ou nem chegou, sem internet: a resposta
        // volta como estava e a conversa é relida, para os cartões mostrarem a situação gravada.
        patchAssistant(() => previous);
        toast.error(e instanceof ApiError ? reasonMessage(e) : NO_CONNECTION);
        scheduleSync(0);
      } else if (giveBack()) {
        // Nada começou (Orvya IA indisponível, teto do mês, muitas perguntas seguidas, sem internet).
        toast.error(e instanceof ApiError ? reasonMessage(e) : NO_CONNECTION);
        // Sem internet, o pedido pode ter chegado e só a resposta se perdido; recusado, os cartões podem ter mudado em outra
        // tela: a conversa relida mostra.
        scheduleSync(0);
      } else {
        patchAssistant((m) => ({
          ...m,
          status: 'FAILED',
          error: 'A conexão caiu antes do fim da resposta. Tente de novo.',
        }));
        // A resposta segue no servidor: relida em seguida, a conversa volta a acompanhá-la.
        scheduleSync(300);
      }
    } finally {
      const mine = attached();
      if (mine) {
        release();
        if (finished) setAnnounce('Resposta pronta.');
      } else if (answered) void qc.invalidateQueries({ queryKey: CHAT_KEYS.detail(answered) });
      void qc.invalidateQueries({ queryKey: CHAT_KEYS.lists });
      // A página aberta ao lado do chat mostra na hora o que o Orvya IA gravou nela.
      if (wrote) void qc.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'captain' });
      // O saldo de créditos do cabeçalho principal muda a cada resposta.
      void qc.invalidateQueries({ queryKey: STATUS_KEY });
      const id = threadRef.current.id;
      if (mine && finished && id) {
        // A tela já tem a conversa gravada: vai para o cache sem reler do servidor. Antes, cancela uma leitura em curso
        // (o cancelamento devolve o estado anterior e apagaria o que for gravado antes de ele terminar).
        await qc.cancelQueries({ queryKey: CHAT_KEYS.detail(id) });
        const t = threadRef.current;
        if (!stream.current && t.id === id && t.chat)
          qc.setQueryData(CHAT_KEYS.detail(id), { chat: t.chat, messages: t.messages });
      }
    }
  };

  /** Envio em preparo (lendo os anexos), antes de `run` marcar `stream.current`: barra um segundo envio nesse intervalo. */
  const preparing = useRef(false);
  /** Último pedido de fora já tratado: o mesmo pedido nunca é enviado duas vezes (o StrictMode roda o efeito de novo). */
  const handledRequest = useRef(0);

  const deliver = async (value: ComposerSubmit) => {
    preparing.current = true;
    // Lidas já no envio: a pessoa pode mudar de página ou de conversa enquanto os anexos são preparados.
    const page = getPage();
    const target = threadRef.current.id;
    const files = value.attachments ?? [];
    const optimistic: ChatMessage = {
      id: `local-${Date.now()}`,
      role: 'USER',
      content: value.content,
      parts: files.map((a) => ({
        type: 'attachment' as const,
        name: a.name,
        mime: a.type,
        size: a.size,
        preview: a.preview,
      })),
      mentions: value.mentions,
      skill: value.skill?.id ?? null,
      proposals: [],
      status: 'OK',
      error: null,
      createdAt: new Date().toISOString(),
    };
    let attachments: File[] = [];
    try {
      attachments = await Promise.all(files.map(attachmentFile));
    } catch {
      preparing.current = false;
      toast.error('Não foi possível ler os arquivos anexados.');
      setRestoreValue(value);
      return;
    }
    // `run` marca `stream.current` logo no início, antes do primeiro await: daqui em diante é ele que barra outro envio.
    preparing.current = false;
    if (threadRef.current.id !== target) {
      toast.error('Você mudou de conversa antes do envio. A pergunta voltou para a caixa.');
      setRestoreValue(value);
      return;
    }
    void run(
      {
        kind: 'send',
        body: {
          chatId: target,
          content: value.content,
          mentions: value.mentions.map(({ type, id }) => ({ type, id })),
          skill: value.skill?.id ?? null,
          ...(attachments.length ? { attachments } : {}),
          ...(value.deep ? { deep: true } : {}),
          ...(page ? { page } : {}),
        },
      },
      optimistic,
      value,
    );
  };

  /** Devolve `false` quando não envia (outra resposta em curso ou outro envio em preparo): o texto fica na caixa. */
  const send = (value: ComposerSubmit) => {
    // `stream.current`, e não `busy`: um pedido vindo de fora (a pílula da Área de trabalho) envia logo depois de parar a
    // resposta anterior, antes de o estado `busy` da tela ser atualizado.
    if (stream.current || preparing.current) return false;
    if (threadRef.current.messages.some((m) => m.status === 'STREAMING')) return false;
    void deliver(value);
    return true;
  };

  /** A pessoa respondeu aos cartões de confirmação de uma resposta: grava o que ela autorizou e a resposta continua. */
  const decide = (messageId: string, decisions: { callId: string; approved: boolean }[]) => {
    if (answering || !decisions.length) return;
    void run({ kind: 'decide', messageId, decisions }, null);
  };

  // A atividade já está criada: uma falha passageira não pode perder a marca.
  const { mutate: saveMark } = useMutation({
    mutationFn: (mark: Parameters<typeof markProposal>) => markProposal(...mark),
    retry: 3,
  });
  /** A pessoa criou a atividade de uma proposta: a proposta guarda qual, para o cartão não a oferecer de novo. */
  const markCreated = (messageId: string, position: number, activityId: string) => {
    setThread((t) => ({
      ...t,
      messages: t.messages.map((m) =>
        m.id === messageId
          ? { ...m, proposals: m.proposals.map((p, n) => (n === position ? { ...p, activityId } : p)) }
          : m,
      ),
    }));
    const { id, chat, messages } = threadRef.current;
    // Com uma resposta em curso, a conversa vai para o cache no fim dela.
    if (id && chat && !stream.current) qc.setQueryData(CHAT_KEYS.detail(id), { chat, messages });
    saveMark([messageId, position, activityId]);
  };

  const regenerate = () => {
    const { id, messages } = threadRef.current;
    if (answering || !id) return;
    // O servidor usa a página em que a pergunta foi feita; esta só vale para as mensagens antigas, que não a guardaram.
    const page = getPage();
    const messageId = messages.filter((m) => !isLocal(m)).at(-1)?.id;
    void run(
      { kind: 'send', body: { chatId: id, regenerate: true, messageId, ...(page ? { page } : {}) } },
      null,
    );
  };

  const suggest = (skill: ChatSkill) => {
    if (INSTANT.has(skill.id) && !skill.mention) send({ content: '', mentions: [], skill, attachments: [] });
    else composer.current?.applySkill(skill);
  };

  // Pedido vindo de fora do chat (a pílula da Área de trabalho, "Conversar sobre este processo", o histórico): o que traz
  // um item, uma habilidade ou uma pergunta começa uma conversa nova.
  useEffect(() => {
    if (!request || !config.data) return;
    // Nas listas de conversas e de habilidades a caixa não existe: volta ao chat e trata o pedido em seguida.
    if (!composer.current) return setPane('chat');
    if (handledRequest.current === request.id) return;
    handledRequest.current = request.id;
    onRequestDone();
    if (request.view === 'history') {
      setPane('history');
      return;
    }
    handleRequest(request);
    // `handleRequest` muda a cada render; o pedido é tratado uma vez só (handledRequest e onRequestDone).
  }, [request, config.data, skills, status.isPending, feature.visible, pane]);

  /**
   * Trata um pedido (de fora do chat ou de uma sugestão da página): o que traz um item, uma habilidade ou uma pergunta
   * começa uma conversa nova; a pergunta pronta já é enviada, com a habilidade e os itens citados.
   */
  function handleRequest(request: CaptainRequest) {
    if (!config.data || !composer.current) return;
    const fresh = !!(request.prefill || request.send !== undefined || request.skill || request.picker);
    if (fresh && (threadRef.current.id || threadRef.current.messages.length)) {
      resetThread(null);
      onChatId(null, { replace: true });
    }
    setPane('chat');
    if (request.send !== undefined) {
      const mentions = (request.mentions ?? []).filter((m) => config.data.mentionTypes.includes(m.type));
      const value = {
        content: request.send,
        mentions,
        skill: (request.skill && skills.find((s) => s.id === request.skill)) || null,
        attachments: [],
      };
      if (!send(value)) setRestoreValue(value);
      return;
    }
    const skill = request.skill ? skills.find((s) => s.id === request.skill) : undefined;
    if (skill) {
      suggest(skill);
      return;
    }
    if (request.picker) {
      // Depois de o painel se acomodar na moldura: aberta antes, a lista perdia o foco e fechava, e sobrava só o "@".
      setTimeout(() => composer.current?.openPicker(), 60);
      return;
    }
    const prefill = request.prefill;
    if (prefill) {
      const mention =
        prefill.mention && config.data.mentionTypes.includes(prefill.mention.type)
          ? { ...prefill.mention, label: prefill.mention.label || MENTION_META[prefill.mention.type].label }
          : null;
      composer.current.prefill({
        text: prefill.text,
        skill: skills.find((s) => s.id === prefill.skill) ?? null,
        mention,
      });
    }
    composer.current.focus();
  }

  // O painel abriu (ou mudou de moldura): a caixa recebe o foco.
  useEffect(() => {
    if (focusKey) composer.current?.focus();
  }, [focusKey]);

  // ---------- conversas ----------

  const newChat = () => {
    setPane('chat');
    if (!chatId && !threadRef.current.messages.length) return composer.current?.focus();
    resetThread(null);
    onChatId(null);
    requestAnimationFrame(() => composer.current?.focus());
  };

  const openChat = (id: string) => {
    setPane('chat');
    if (id === threadRef.current.id) return;
    onChatId(id);
  };

  const updateChat = async (chat: ChatSummary, body: { title?: string; pinned?: boolean }) => {
    try {
      const updated = await api.patch<ChatSummary>(`/captain/chats/${chat.id}`, body);
      if (threadRef.current.id === chat.id)
        setThread((t) => ({ ...t, chat: { ...(t.chat ?? chat), ...updated } }));
      void qc.invalidateQueries({ queryKey: CHAT_KEYS.lists });
      void qc.invalidateQueries({ queryKey: CHAT_KEYS.detail(chat.id) });
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const saveTitle = (chat: ChatSummary, title: string) => {
    setRenaming(null);
    if (title !== chat.title) void updateChat(chat, { title });
  };

  const removeChat = async (chat: ChatSummary) => {
    const ok = await confirm({
      title: 'Excluir conversa?',
      message: `“${chat.title}” e as mensagens dela serão excluídas. Itens criados a partir dela continuam no Orvya.`,
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.del(`/captain/chats/${chat.id}`);
      qc.removeQueries({ queryKey: CHAT_KEYS.detail(chat.id) });
      void qc.invalidateQueries({ queryKey: CHAT_KEYS.lists });
      if (threadRef.current.id === chat.id) {
        resetThread(null);
        onChatId(null, { replace: true });
      }
      toast.success('Conversa excluída.');
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  const chatMenu = (chat: ChatSummary, at: 'list' | 'header') => [
    {
      label: chat.pinned ? 'Desafixar' : 'Fixar',
      icon: <Icon name="pin" aria-hidden />,
      onClick: () => void updateChat(chat, { pinned: !chat.pinned }),
    },
    {
      label: 'Renomear',
      icon: <Icon name="edit" aria-hidden />,
      onClick: () => setRenaming({ id: chat.id, at }),
    },
    { separator: true },
    {
      label: 'Excluir',
      icon: <Icon name="trash-alt" aria-hidden />,
      danger: true,
      onClick: () => void removeChat(chat),
    },
  ];

  // ---------- tela ----------

  const isFull = mode === 'full';
  const col = isFull ? FULL_COLUMN : PANEL_COLUMN;
  const admin = perms.can('admin.access');

  /** Botões do topo do painel: o layout (barra lateral, flutuante, tela cheia) e fechar, como no Breeze. */
  const layoutLabel = (value: CaptainMode, label: string) => (
    <span className="flex w-full items-center gap-6">
      {label}
      {mode === value && <Glyph name="check" className="ml-auto" />}
    </span>
  );
  const layoutMenu = (
    <Dropdown
      align="end"
      trigger={(p) => (
        <IconButton {...p} size="icon-sm" variant="ghost" label="Alterar layout" className={TOOL}>
          <Glyph name={mode} />
        </IconButton>
      )}
      items={[
        {
          label: layoutLabel('side', 'Barra lateral'),
          icon: <Glyph name="side" />,
          onClick: () => onMode('side'),
        },
        {
          label: layoutLabel('floating', 'Flutuante'),
          icon: <Glyph name="floating" />,
          onClick: () => onMode('floating'),
        },
        {
          label: layoutLabel('full', 'Tela cheia'),
          icon: <Glyph name="full" />,
          onClick: () => onMode('full'),
        },
      ]}
    />
  );
  // Como no Breeze, o layout fica ao lado do fechar nas três molduras.
  const headTools = (
    <>
      {layoutMenu}
      <IconButton
        size="icon-sm"
        variant="ghost"
        label={`Fechar o ${brand.name}`}
        className={TOOL}
        onClick={onClose}
      >
        <Icon name="times" aria-hidden />
      </IconButton>
    </>
  );

  if (status.isPending)
    return (
      <div className="captain-breeze flex h-full items-center justify-center" data-mode={mode}>
        <div className="w-48">
          <Skeleton height={32} />
        </div>
      </div>
    );
  if (!feature.visible) {
    return (
      <div className="captain-breeze flex h-full flex-col" data-mode={mode}>
        <div className="captain-breeze-head">
          <span className="flex-1" />
          {headTools}
        </div>
        <div className="px-4 py-10">
          <h1 className="sr-only">{ia}</h1>
          <EmptyState
            title={`O ${ia} não está ativo neste escritório`}
            description={`O ${ia} responde perguntas sobre processos, prazos, publicações e clientes, calcula prazos e redige minutas. Quem administra o escritório liga em Configurações › ${ia}.`}
            action={
              admin ? (
                <Button onClick={() => navigate('/app/config/captain')}>
                  Abrir as configurações do {ia}
                </Button>
              ) : undefined
            }
          />
        </div>
      </div>
    );
  }

  const first = me.user.name.trim().split(/\s+/)[0] ?? '';
  const loadingChat = !!chatId && thread.messages.length === 0 && detail.isPending;
  const notFound = detail.error instanceof ApiError && detail.error.status === 404;
  const missing = !!chatId && notFound && thread.messages.length === 0;
  const title = thread.chat?.title ?? (chatId ? (chats.data?.find((c) => c.id === chatId)?.title ?? '') : '');
  const lastIndex = thread.messages.length - 1;

  const starting = empty && pane === 'chat';
  // Conversa nova: as sugestões da página aberta e, depois, as habilidades que elas ainda não trazem.
  const suggestions: Suggestion[] = [
    ...pageSuggestions.map((item) => {
      const skill = skills.find((s) => s.id === item.request.skill);
      return {
        key: item.key,
        icon: skill ? skillIcon(skill.id) : ('comment-alt' as const),
        title: item.label,
        description: item.hint ?? skill?.description,
        onClick: () => handleRequest(item.request),
      };
    }),
    ...SHORTCUTS.flatMap(({ id, title }) => {
      const skill = skills.find((s) => s.id === id);
      if (!skill || pageSuggestions.some((item) => item.request.skill === id)) return [];
      return [
        { key: id, icon: skillIcon(id), title, description: skill.description, onClick: () => pick(skill) },
      ];
    }),
  ].slice(0, isFull ? SUGGESTIONS_SHOWN.full : SUGGESTIONS_SHOWN.panel);

  // Documentos prontos desta conversa, do mais novo ao mais antigo (o botão do cabeçalho).
  const documents = [
    ...new Map(
      thread.messages
        .flatMap((m) => m.proposals)
        .filter((p): p is DocumentLike => p.type === 'FILE' || p.type === 'DOCUMENT')
        .map((p) => [documentKey(p), p] as const),
    ).values(),
  ].reverse();
  const docsList = isFull && docsOpen && !panel && documents.length > 0 && pane === 'chat';
  /** Mais de um dia na conversa: só aí o separador de dia aparece. */
  const manyDays = new Set(thread.messages.map((m) => dayLabel(m.createdAt)).filter(Boolean)).size > 1;

  /** Continuação sugerida no fim da resposta: vira a próxima pergunta. */
  const ask = (content: string) => {
    send({ content, mentions: [], skill: null, attachments: [] });
  };
  /** Habilidade da pergunta que a resposta `n` atende. */
  const skillOf = (n: number) => {
    const question = thread.messages
      .slice(0, n)
      .filter((m) => m.role === 'USER')
      .at(-1);
    return question?.skill ? (skills.find((s) => s.id === question.skill)?.label ?? null) : null;
  };

  /** Volta: da parte da base para as Fontes e, do resto, para a conversa. */
  const leavePane = () => (pane === 'knowledge' && part ? setPart(null) : setPane('chat'));
  const openKnowledge = () => {
    setPart(null);
    setPane('knowledge');
    // A base precisa da largura da tela cheia.
    if (!isFull) onMode('full');
  };
  const paneTitle =
    pane === 'knowledge' && part
      ? (KNOWLEDGE_SECTIONS.find((s) => s.key === part.section)?.label ?? PANE_TITLE.knowledge)
      : pane === 'chat'
        ? ''
        : PANE_TITLE[pane];

  const onPageKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (pane !== 'chat') leavePane();
    else if (answering) stop();
  };
  const pick = (skill: ChatSkill) => {
    setPane('chat');
    suggest(skill);
  };

  // Menu "Orvya IA ▾" do painel (o "Breeze ▾" do HubSpot): conversas, habilidades e, para quem administra, a base de
  // conhecimento e as configurações.
  const brandItems: MenuItem[] = [
    { label: 'Novo chat', icon: <Glyph name="newChat" />, onClick: newChat },
    { label: 'Conversas', icon: <Glyph name="chats" />, onClick: () => setPane('history') },
    { label: 'Habilidades', icon: <Glyph name="skills" />, onClick: () => setPane('skills') },
    { label: 'Documentos', icon: <Glyph name="doc" />, onClick: () => setPane('documents') },
    { separator: true, hidden: !admin && !chatgpt },
    {
      label: brand.engine === 'chatgpt' ? 'Meu ChatGPT' : 'Usar o meu ChatGPT',
      icon: <ChatgptIcon />,
      hidden: !chatgpt,
      onClick: () => navigate(CHATGPT_PATH),
    },
    {
      label: 'Conhecimento',
      icon: <Glyph name="knowledge" />,
      hidden: !admin,
      onClick: openKnowledge,
    },
    {
      label: `Configurações do ${ia}`,
      icon: <Glyph name="settings" />,
      hidden: !admin,
      onClick: () => navigate(captainConfigHref(CAPTAIN_CONFIG_SECTIONS[0].key)),
    },
  ];

  /** O que as linhas das duas listas de conversas (Recentes e Conversas) precisam para renomear e abrir o menu. */
  const rowActions: RowActions = {
    renaming,
    onRenameEnd: () => setRenaming(null),
    onSaveTitle: saveTitle,
    menu: (chat) => chatMenu(chat, 'list'),
  };

  const renamed = renaming?.at === 'header' && renaming.id === thread.chat?.id ? thread.chat : null;
  const headerTitle = renamed ? (
    <RenameInput
      initial={renamed.title}
      onCancel={() => setRenaming(null)}
      onSave={(value) => saveTitle(renamed, value)}
      className="captain-head-title h-8 min-w-24 flex-1 rounded-none border-0 border-b border-primary bg-transparent px-0 outline-none"
    />
  ) : isFull && pane !== 'chat' ? (
    <PaneTitle title={paneTitle} className="flex-1" onBack={leavePane} />
  ) : title && pane === 'chat' ? (
    <p className="captain-head-title m-0 min-w-0 flex-1 truncate" title={title}>
      {title}
    </p>
  ) : (
    <span className="flex-1" />
  );

  const body =
    pane === 'history' ? (
      <div className={cn(col, 'min-h-0 flex-1 overflow-y-auto pb-4', isFull ? 'pt-4' : 'pt-1')}>
        {!isFull && <PaneTitle title={PANE_TITLE.history} className="mb-2" onBack={() => setPane('chat')} />}
        <HistoryView
          chats={chats}
          search={search}
          chatId={chatId}
          onSearch={setSearch}
          onOpen={openChat}
          {...rowActions}
        />
      </div>
    ) : pane === 'skills' ? (
      <div className={cn(col, 'min-h-0 flex-1 overflow-y-auto pb-4', isFull ? 'pt-4' : 'pt-1')}>
        {!isFull && <PaneTitle title={PANE_TITLE.skills} className="mb-2" onBack={() => setPane('chat')} />}
        <p className="m-0 mb-3 px-1 text-[13px] text-muted-foreground">
          Instruções prontas para as tarefas do dia a dia. Também dá para escolher digitando / na caixa.
        </p>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {skills.map((skill) => (
            <li key={skill.id}>
              <button
                type="button"
                disabled={!feature.usable}
                onClick={() => pick(skill)}
                className="captain-breeze-skill"
              >
                <Icon name={skillIcon(skill.id)} className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm text-foreground">{skill.label}</span>
                  <span className="block text-xs leading-snug text-muted-foreground">
                    {skill.description}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    ) : pane === 'documents' ? (
      <div className={cn(col, 'min-h-0 flex-1 overflow-y-auto pb-4', isFull ? 'pt-4' : 'pt-1')}>
        {!isFull && <PaneTitle title={paneTitle} className="mb-2" onBack={leavePane} />}
        <DocumentsView onOpenChat={openChat} />
      </div>
    ) : pane === 'knowledge' ? (
      <div className="flex min-h-0 flex-1 flex-col">
        {!isFull && <PaneTitle title={paneTitle} className="px-4 pb-2" onBack={leavePane} />}
        <Suspense
          fallback={
            <div className="p-6">
              <Skeleton height={240} />
            </div>
          }
        >
          <KnowledgeHub enabled={status.data?.features.knowledge !== false} place={part} onPlace={setPart} />
        </Suspense>
      </div>
    ) : empty ? (
      // Conversa nova, como a do Operador: a saudação no meio, a caixa logo abaixo e, depois dela, os cartões de sugestão. Sem
      // altura para tudo, a área inteira rola, com o cabeçalho preso.
      <div
        className={cn(
          isFull ? FULL_BOX : PANEL_COLUMN,
          'captain-start motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300',
        )}
      >
        <AssistantLogo estado="abertura" tamanho={40} rotulo="" className="captain-start-mark" />
        <h2 className="captain-start-title">Por onde começamos{first ? `, ${first}` : ''}?</h2>
      </div>
    ) : (
      <Conversation
        key={`${convKey}${loadingChat ? '-carregando' : ''}`}
        contextRef={conversation}
        initial="instant"
        className="min-h-0"
      >
        <ConversationContent
          className={cn(
            col,
            'gap-8 pt-6 pb-8 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300',
          )}
        >
          {loadingChat &&
            [0, 1].map((n) => (
              <div key={n} className="flex flex-col gap-3">
                <div className="ml-auto w-2/3">
                  <Skeleton height={36} />
                </div>
                <Skeleton height={80} />
              </div>
            ))}
          {missing && (
            <EmptyState
              compact
              title="Conversa não encontrada"
              description="Ela pode ter sido excluída. As conversas são só de quem as começou."
              action={<Button onClick={newChat}>Começar uma conversa</Button>}
            />
          )}
          {detail.error && !notFound && thread.messages.length === 0 && (
            <Banner
              tone="danger"
              title="Não foi possível abrir a conversa."
              action={
                <Button size="sm" variant="outline" onClick={() => void detail.refetch()}>
                  Tentar de novo
                </Button>
              }
            >
              {errorMessage(detail.error)}
            </Banner>
          )}
          {thread.messages.map((message, n) => {
            // Separador de dia (Hoje, Ontem, 8 de dezembro), só nas conversas de mais de um dia.
            const day = dayLabel(message.createdAt);
            const previousDay = n > 0 ? dayLabel(thread.messages[n - 1].createdAt) : null;
            const live = message.status === 'STREAMING';
            return (
              <Fragment key={message.id}>
                {manyDays && day && day !== previousDay && (
                  <div role="separator" aria-label={day} className="captain-day">
                    {day}
                  </div>
                )}
                {message.role === 'USER' ? (
                  <UserMessage message={message} skills={skills} />
                ) : (
                  <AssistantMessage
                    message={message}
                    last={n === lastIndex}
                    progress={live ? (progress ?? followProgress(message)) : null}
                    skill={skillOf(n)}
                    onAsk={!answering && feature.usable ? ask : undefined}
                    onRegenerate={!answering && feature.usable ? regenerate : undefined}
                    onDecide={!answering && feature.canDecide ? (d) => decide(message.id, d) : undefined}
                    onCreated={
                      live || message.id.startsWith(LOCAL_ASSISTANT)
                        ? undefined
                        : (position, activityId) => markCreated(message.id, position, activityId)
                    }
                  />
                )}
              </Fragment>
            );
          })}
        </ConversationContent>
        {/* Ir para o fim: a seta num círculo branco com borda, como o "Mais recente" do Jus IA. */}
        <ConversationScrollButton className="no-fill captain-latest" />
      </Conversation>
    );

  return (
    // Escape fecha o histórico ou as habilidades, ou para a resposta (o composer, os menus e o renomear tratam o deles antes).
    <>
      <PanelContext.Provider value={panelApi}>
        <div
          ref={root}
          data-mode={mode}
          data-panel={panel ? '' : undefined}
          data-docs={docsList ? '' : undefined}
          onKeyDown={onPageKeyDown}
          className="captain-chat captain-breeze relative flex h-full min-h-0 w-full overflow-hidden"
        >
          <p className="sr-only" role="status">
            {announce}
          </p>
          {/* O menu fica montado e a largura anima até 0 ao recolher (17/12/2026); recolhido, sai do foco e da leitura. */}
          {isFull && (
            <div
              className="captain-breeze-nav-slot"
              data-open={navOpen || undefined}
              data-resizing={navResizing || undefined}
              style={{ '--captain-nav-w': `${navWidth}px` } as CSSProperties}
              inert={!navOpen}
              aria-hidden={!navOpen || undefined}
            >
              <FullNav
                admin={admin}
                pane={pane}
                empty={empty}
                chatId={chatId}
                chats={chats.data ?? []}
                search={search}
                onNewChat={newChat}
                onPane={setPane}
                onKnowledge={openKnowledge}
                onSearch={setSearch}
                onOpen={openChat}
                onConfig={(href) => navigate(href)}
                {...rowActions}
              />
            </div>
          )}
          {isFull && navOpen && (
            <EdgeResizer
              store={navWidthStore}
              label={`Largura do menu do ${brand.name}`}
              className="captain-breeze-nav-edge"
              width={navWidth}
              resizing={navResizing}
              onWidth={setNavWidth}
              onResizing={setNavResizing}
            />
          )}
          <section
            data-start={starting ? '' : undefined}
            className="relative flex min-h-0 min-w-0 flex-1 flex-col"
            aria-label={`Conversa com o ${brand.name}`}
          >
            {/* Topo: na tela cheia, o botão do menu e o título da conversa; no painel, o "Orvya IA ▾" (que arrasta a janela
              flutuante). À direita, as opções da conversa, o layout e fechar. */}
            <header
              data-captain-drag=""
              data-titled={(!!title && pane === 'chat') || undefined}
              className="captain-breeze-head"
            >
              {isFull ? (
                <IconButton
                  size="icon-sm"
                  variant="ghost"
                  label={navOpen ? 'Recolher o menu' : 'Expandir o menu'}
                  aria-expanded={navOpen}
                  className={TOOL}
                  onClick={() => setNavOpen((v) => !v)}
                >
                  <Icon name="sidebar" aria-hidden />
                </IconButton>
              ) : (
                <Dropdown
                  align="start"
                  trigger={(p) => (
                    <button {...p} type="button" aria-label={brand.name} className="captain-breeze-brand">
                      <AssistantLogo
                        forma="horizontal"
                        tamanho={112}
                        rotulo=""
                        className="captain-brand-full"
                      />
                      <AssistantLogo tamanho={24} rotulo="" className="captain-brand-symbol" />
                      <Glyph name="chevron" className="text-muted-foreground" />
                    </button>
                  )}
                  items={brandItems}
                />
              )}
              {headerTitle}
              {isFull && documents.length > 0 && pane === 'chat' && (
                <button
                  type="button"
                  className="captain-docs-button"
                  aria-label={docsLabel(documents.length)}
                  title="Documentos desta conversa"
                  aria-expanded={docsList}
                  onClick={() => {
                    setDocsOpen(!docsList);
                    if (panel) closePanel();
                  }}
                >
                  <Icon name="file-alt" className="size-4" aria-hidden />
                  {documents.length}
                </button>
              )}
              {!isFull && documents.length === 1 && pane === 'chat' && (
                <button
                  type="button"
                  className="captain-docs-button"
                  aria-label="Documento desta conversa"
                  title="Documento desta conversa"
                  aria-pressed={openKey === documentKey(documents[0])}
                  onClick={() =>
                    openKey === documentKey(documents[0])
                      ? closePanel()
                      : openPanel(documentContent(documents[0]))
                  }
                >
                  <Icon name="file-alt" className="size-4" aria-hidden />1
                </button>
              )}
              {!isFull && documents.length > 1 && pane === 'chat' && (
                <Dropdown
                  align="end"
                  trigger={(p) => (
                    <button
                      {...p}
                      type="button"
                      className="captain-docs-button"
                      aria-label={docsLabel(documents.length)}
                      title="Documentos desta conversa"
                    >
                      <Icon name="file-alt" className="size-4" aria-hidden />
                      {documents.length}
                    </button>
                  )}
                  items={documents.map((doc) => ({
                    label: doc.title,
                    icon: <Icon name="file-alt" aria-hidden />,
                    onClick: () => openPanel(documentContent(doc)),
                  }))}
                />
              )}
              {thread.chat && pane === 'chat' && (
                <Dropdown
                  align="end"
                  trigger={(p) => (
                    <IconButton
                      {...p}
                      size="icon-sm"
                      variant="ghost"
                      label="Opções da conversa"
                      className={TOOL}
                    >
                      <Icon name="ellipsis-v" aria-hidden />
                    </IconButton>
                  )}
                  items={chatMenu(thread.chat, 'header')}
                />
              )}
              {headTools}
            </header>

            {!feature.usable && feature.reason && (
              <div className={cn(col, 'pt-2')}>
                <Banner tone="warning" title={`O ${brand.name} não pode responder agora`}>
                  {feature.reason}
                </Banner>
              </div>
            )}
            {feature.usable && status.data?.credits?.low && (
              <div className={cn(col, 'pt-2')}>
                <Banner tone="warning">
                  Restam {formatCredits(status.data.credits.left)} dos{' '}
                  {formatCredits(status.data.credits.total)} créditos do {ia} neste mês. Quando acabarem, ele
                  volta a responder no dia 1º.
                </Banner>
              </div>
            )}

            {body}

            {/* A caixa fica no pé e, na conversa nova, no meio, entre a saudação e as sugestões. Montada sempre no mesmo lugar,
                também no histórico e nas habilidades (escondida), para não perder o texto nem o foco. */}
            {!missing && (
              <div
                className={cn(
                  isFull ? FULL_BOX : PANEL_COLUMN,
                  'captain-dock relative shrink-0 pb-2',
                  pane !== 'chat' && 'hidden',
                )}
              >
                <Composer
                  ref={composer}
                  name={brand.name}
                  autoFocus={!quiet}
                  skills={skills}
                  mentionTypes={mentionTypes}
                  usable={feature.usable}
                  unusableReason={feature.reason}
                  busy={answering}
                  onSubmit={send}
                  onStop={stop}
                  onNewChat={thread.messages.length ? newChat : undefined}
                />
                <p className="captain-caution">
                  O {brand.name} pode errar: confira antes de usar.
                  {brand.engine === 'chatgpt' && ' Usando o seu plano do ChatGPT.'}
                </p>
              </div>
            )}
            {starting && (
              <div className={cn(isFull ? FULL_BOX : PANEL_COLUMN, 'captain-start-after')}>
                {feature.usable && <SuggestionCards items={suggestions} />}
              </div>
            )}
          </section>
          {docsList && (
            <ChatDocuments documents={documents} onOpen={(doc) => openPanel(documentContent(doc))} />
          )}
          {/* Na tela cheia, o documento entra aqui, ao lado da conversa; nas outras molduras, num portal junto da janela. */}
          {panel && shown && (
            <DocumentPanel
              content={panel.content}
              takeFocus={panel.clicked}
              mode={mode}
              root={root}
              saved={savedDocs}
              onSaved={(key, id) => setSavedDocs((now) => ({ ...now, [key]: id }))}
              onClose={closePanel}
            />
          )}
        </div>
      </PanelContext.Provider>
    </>
  );
}

/** Títulos do que entra no lugar da conversa. */
const PANE_TITLE = {
  history: 'Conversas',
  skills: 'Habilidades',
  documents: 'Documentos',
  knowledge: 'Conhecimento',
} as const;
const docsLabel = (n: number) => (n === 1 ? 'Documento desta conversa' : `${n} documentos desta conversa`);

interface Suggestion {
  key: string;
  icon: IconName;
  title: string;
  description?: string;
  onClick: () => void;
}

/** Sugestões da conversa nova, em cartões embaixo da caixa. */
function SuggestionCards({ items }: { items: Suggestion[] }) {
  if (!items.length) return null;
  return (
    <div role="list" aria-label="Sugerido" className="captain-suggestions">
      {items.map((item) => (
        <div key={item.key} role="listitem">
          <button type="button" className="captain-suggestion" onClick={item.onClick}>
            <Icon name={item.icon} className="size-4" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block truncate">{item.title}</span>
              {item.description && (
                <span className="captain-suggestion-note block truncate">{item.description}</span>
              )}
            </span>
          </button>
        </div>
      ))}
    </div>
  );
}

/** Documentos prontos da conversa, à direita na tela cheia; o clique abre o documento no lugar da lista. */
function ChatDocuments({
  documents,
  onOpen,
}: {
  documents: DocumentLike[];
  onOpen: (doc: DocumentLike) => void;
}) {
  return (
    <aside className="captain-docs" aria-label="Documentos desta conversa">
      <h2 className="captain-docs-title">
        Documentos <span className="tabular-nums">{documents.length}</span>
      </h2>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {documents.map((doc) => (
          <li key={documentKey(doc)}>
            <button type="button" className="captain-docs-row" title={doc.title} onClick={() => onOpen(doc)}>
              <span className="captain-doc-icon" aria-hidden>
                <Icon name="file-alt" />
              </span>
              <span className="min-w-0 flex-1 truncate">{doc.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </aside>
  );
}

/** Título do histórico e das habilidades, com a volta para a conversa: no painel, no corpo; na tela cheia, no cabeçalho. */
function PaneTitle({ title, className, onBack }: { title: string; className?: string; onBack: () => void }) {
  return (
    <div className={cn('flex min-w-0 items-center gap-1', className)}>
      <IconButton size="icon-sm" variant="ghost" label="Voltar" className={TOOL} onClick={onBack}>
        <Icon name="arrow-left" aria-hidden />
      </IconButton>
      <h2 className="captain-head-title m-0 truncate">{title}</h2>
    </div>
  );
}

interface RowActions {
  renaming: Renaming;
  onRenameEnd: () => void;
  onSaveTitle: (chat: ChatSummary, title: string) => void;
  menu: (chat: ChatSummary) => MenuItem[];
}

/** Conversa numa lista: o campo do nome ao renomear ou o botão que a abre (`children`) com o ⋯ no fim da linha. */
function ChatRow({
  chat,
  className,
  actionsClass,
  renaming,
  onRenameEnd,
  onSaveTitle,
  menu,
  children,
}: RowActions & {
  chat: ChatSummary;
  className?: string;
  actionsClass?: string;
  children: (titleRef: (el: HTMLElement | null) => void) => ReactElement;
}) {
  return (
    <ConversationItem className={cn(className, 'group/chat relative')}>
      {renaming?.at === 'list' && renaming.id === chat.id ? (
        <RenameInput
          initial={chat.title}
          onCancel={onRenameEnd}
          onSave={(value) => onSaveTitle(chat, value)}
        />
      ) : (
        <>
          <TitleTip title={chat.title}>{children}</TitleTip>
          <span
            className={cn(
              'absolute top-1/2 right-1 -translate-y-1/2 opacity-0 transition-opacity group-hover/chat:opacity-100 has-focus-visible:opacity-100 has-[[aria-expanded=true]]:opacity-100',
              actionsClass,
            )}
          >
            <Dropdown
              align="end"
              trigger={(p) => (
                <IconButton
                  {...p}
                  size="icon-xs"
                  variant="ghost"
                  label={`Opções da conversa ${chat.title}`}
                  title="Opções da conversa"
                  className={ROW_TOOL}
                >
                  <Icon name="ellipsis-v" aria-hidden />
                </IconButton>
              )}
              items={menu(chat)}
            />
          </span>
        </>
      )}
    </ConversationItem>
  );
}

/**
 * Menu da tela cheia, como o do Operador da Intercom: a marca no cabeçalho, a pesquisa (que filtra as conversas logo abaixo),
 * Novo chat, Habilidades, a base de conhecimento (para quem administra) e as conversas, com as fixadas primeiro. "Conversas"
 * abre a lista inteira, por data.
 */
function FullNav({
  admin,
  pane,
  empty,
  chatId,
  chats,
  search,
  onNewChat,
  onPane,
  onKnowledge,
  onSearch,
  onOpen,
  onConfig,
  ...rowActions
}: RowActions & {
  admin: boolean;
  pane: Pane;
  empty: boolean;
  chatId: string | undefined;
  chats: ChatSummary[];
  search: string;
  onNewChat: () => void;
  onPane: (pane: Pane) => void;
  onKnowledge: () => void;
  onSearch: (value: string) => void;
  onOpen: (id: string) => void;
  onConfig: (href: string) => void;
}) {
  // O mesmo item do menu lateral do app (AppShell), com o ícone de 16 px.
  const item = (current: boolean, icon: ReactElement, label: string, onClick: () => void) => (
    <button
      type="button"
      aria-current={current ? 'page' : undefined}
      onClick={onClick}
      className={cn(sidebarNavigationItemClass, 'captain-breeze-nav-item shrink-0')}
    >
      {icon}
      <span className="min-w-0 truncate">{label}</span>
    </button>
  );
  const glyph = (name: BreezeGlyphName) => <Glyph name={name} className="size-4!" />;
  const list = chats.slice(0, search ? 50 : 20);
  const brand = useAssistantBrand();
  return (
    <nav aria-label={`Menu do ${brand.name}`} className="captain-breeze-nav">
      <div className="captain-nav-head">
        <span className="captain-brand">
          <AssistantLogo forma="horizontal" tamanho={112} />
          <BetaBadge />
        </span>
      </div>
      <div className="captain-nav-body">
        <SearchBox
          value={search}
          onCommit={onSearch}
          commitDelay={250}
          inputLabel="Pesquisar nas conversas"
          placeholder="Pesquisar…"
          className="mb-2 w-full"
        />
        {item(
          pane === 'chat' && empty,
          <Icon name="plus" className="size-4!" aria-hidden />,
          'Novo chat',
          onNewChat,
        )}
        {item(pane === 'skills', glyph('skills'), 'Habilidades', () => onPane('skills'))}
        {item(pane === 'documents', glyph('doc'), 'Documentos', () => onPane('documents'))}
        {admin && (
          <>
            {item(pane === 'knowledge', glyph('knowledge'), 'Conhecimento', onKnowledge)}
            {item(false, glyph('settings'), 'Configurações', () =>
              onConfig(captainConfigHref(CAPTAIN_CONFIG_SECTIONS[0].key)),
            )}
          </>
        )}
        <span aria-hidden className="captain-nav-line" />
        <button
          type="button"
          className="captain-nav-label"
          aria-current={pane === 'history' ? 'page' : undefined}
          title="Ver todas, por data"
          onClick={() => onPane('history')}
        >
          Conversas
        </button>
        {search && !list.length && (
          <p className="m-0 px-3 py-1.5 text-[13px] text-muted-foreground">Nenhuma conversa encontrada.</p>
        )}
        {list.length > 0 && (
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {list.map((chat) => (
              <ChatRow key={chat.id} chat={chat} className="captain-breeze-recent-row" {...rowActions}>
                {(titleRef) => (
                  <button
                    type="button"
                    aria-current={chat.id === chatId && pane === 'chat' ? 'page' : undefined}
                    onClick={() => onOpen(chat.id)}
                    className="captain-breeze-recent"
                  >
                    <span ref={titleRef} className="min-w-0 flex-1 truncate">
                      {chat.title}
                    </span>
                    {chat.pinned && <PinnedMark />}
                  </button>
                )}
              </ChatRow>
            ))}
          </ul>
        )}
      </div>
    </nav>
  );
}

function RenameInput({
  initial,
  onSave,
  onCancel,
  className,
}: {
  initial: string;
  onSave: (value: string) => void;
  onCancel: () => void;
  /** Aparência do campo; o padrão é o campo com borda da lista de conversas. */
  className?: string;
}) {
  const [value, setValue] = useState(initial);
  const done = useRef(false);
  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    const title = value.trim();
    if (save && title) onSave(title.slice(0, 120));
    else onCancel();
  };
  return (
    <input
      // Campo aberto pela ação "Renomear": já recebe o foco com o nome selecionado.
      autoFocus
      aria-label="Nome da conversa"
      value={value}
      maxLength={120}
      onChange={(e) => setValue(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finish(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(true);
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        }
      }}
      className={
        className ??
        'field-plain h-9 w-full rounded-md border border-(--captain-line) bg-background px-2 text-sm outline-none'
      }
    />
  );
}

/** As conversas guardadas, no corpo do painel: a busca, os grupos por data e o menu de cada conversa. */
function HistoryView({
  chats,
  search,
  chatId,
  onSearch,
  onOpen,
  ...rowActions
}: RowActions & {
  chats: ReturnType<typeof useChats>;
  search: string;
  chatId: string | undefined;
  onSearch: (value: string) => void;
  onOpen: (id: string) => void;
}) {
  return (
    <div>
      <SearchBox
        value={search}
        onCommit={onSearch}
        commitDelay={250}
        inputLabel="Buscar nas conversas"
        placeholder="Pesquise no seu histórico"
        className="mb-3 w-full"
      />
      {chats.isPending && <Skeleton height={32} count={5} />}
      {chats.error && <p className="m-0 px-1 text-sm text-destructive">{errorMessage(chats.error)}</p>}
      {chats.data && !chats.data.length && (
        <p className="m-0 px-1 py-4 text-sm text-muted-foreground">
          {search ? `Nenhuma conversa com “${search}”.` : 'Suas conversas aparecem aqui. Só você as vê.'}
        </p>
      )}
      <nav aria-label="Histórico de conversas">
        {groupChats(chats.data ?? []).map((group) => (
          <section key={group.label} aria-label={group.label} className="mt-4 first:mt-0">
            <h3 className="m-0 px-3 pb-1.5 text-sm font-normal text-muted-foreground">{group.label}</h3>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {group.chats.map((chat) => (
                <ChatRow key={chat.id} chat={chat} actionsClass="max-md:opacity-100" {...rowActions}>
                  {(titleRef) => (
                    <button
                      type="button"
                      onClick={() => onOpen(chat.id)}
                      className={cn(
                        'flex w-full cursor-pointer items-center gap-2 rounded-control-md border-0 bg-transparent py-2 pr-9 pl-3 text-left text-sm text-foreground transition-colors hover:bg-action-hover',
                        chat.id === chatId && 'bg-accent font-medium text-accent-foreground',
                      )}
                    >
                      <span ref={titleRef} className="min-w-0 flex-1 truncate">
                        {chat.title}
                      </span>
                      {chat.pinned && <PinnedMark />}
                    </button>
                  )}
                </ChatRow>
              ))}
            </ul>
          </section>
        ))}
      </nav>
    </div>
  );
}
