import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { cn } from '@orvya/ui/lib/utils';
import { readPreference, useSavePreference } from '@/lib/accountPreference';
import { useMe } from '@/lib/auth';
import { isNewUser } from '@/modules/workspace/homeLayout';
import { useCaptainFeature } from '../api';
import type { CaptainChatPrefill } from '../CaptainChatButton';
import type { ChatMention } from '../chat/api';
import { useAssistantBrand } from '../brand';
import { EdgeResizer, storedWidth } from '../EdgeResizer';
import { pageContext, type PageContext } from './pageContext';

/**
 * Orvya IA no formato do Breeze do HubSpot (16/12/2026, a pedido do dono): o mesmo chat em três modos, que a
 * pessoa troca pelo botão de layout do painel e que fica guardado no navegador.
 * - Barra lateral: um cartão de 400 px colado ao menu, que empurra a página (ela continua usável ao lado).
 * - Flutuante: uma janela sobre a página, no canto inferior esquerdo; arrasta pelo topo e redimensiona pelos 4 cantos.
 * - Tela cheia: a página /app/captain, com o menu de conversas à esquerda.
 *
 * A conversa é uma instância só nos três modos: ela é desenhada num nó fixo (portal) que muda de moldura. Trocar de modo,
 * fechar o painel ou mudar de página não interrompe a resposta que está chegando nem apaga o texto da caixa.
 *
 * Contas novas (23/12/2026, pedido do dono): no Início, o painel já vem aberto na barra lateral, e fechar ou trocar o layout
 * fica salvo na conta. Só no Início: nas outras páginas ele abre quando a pessoa pede. As contas anteriores seguem como eram.
 */

export type CaptainMode = 'side' | 'floating' | 'full';

/** O que abrir no chat: um item citado, uma habilidade, uma pergunta já enviada, a lista de "@" ou o histórico. */
export interface CaptainRequest {
  prefill?: CaptainChatPrefill;
  /** Envia esta pergunta numa conversa nova (a caixa compacta, as sugestões da página). */
  send?: string;
  /** Itens citados na pergunta enviada (ex.: o processo da página aberta). */
  mentions?: ChatMention[];
  /** Aplica a habilidade (as instantâneas já enviam) numa conversa nova. */
  skill?: string;
  /** Abre a lista de "@" numa conversa nova (Escolher processo ou cliente). */
  picker?: 'mention';
  /** Abre o histórico de conversas. */
  view?: 'history';
}

export interface CaptainRequestEnvelope extends CaptainRequest {
  id: number;
}

interface OpenOptions extends CaptainRequest {
  mode?: CaptainMode;
  /** Abre aquela conversa (null: uma nova) antes de mostrar o painel. */
  chat?: string | null;
  /** Volta a barra lateral à largura padrão, sem a que a pessoa ajustou pela alça. */
  resetWidth?: boolean;
}

interface AssistantContext {
  /** O chat do Orvya IA está ligado no escritório e a pessoa pode vê-lo. */
  available: boolean;
  mode: CaptainMode;
  /** Painel à vista (barra lateral ou flutuante) ou a tela cheia aberta. */
  open: boolean;
  panelOpen: boolean;
  openCaptain: (request?: OpenOptions) => void;
  syncFromRoute: (id: string | null) => void;
  /** Nó fixo onde a conversa é desenhada. */
  node: HTMLDivElement | null;
  /** Muda a cada pedido de largura padrão da barra lateral. */
  widthKey: number;
}

const Ctx = createContext<AssistantContext | null>(null);

/** A tela cheia (o mesmo caminho de CAPTAIN_CHAT_PATH, repetido aqui para os dois arquivos não se importarem em círculo). */
const CAPTAIN_CHAT_PATH = '/app/captain';
const chatPath = (id: string | null) => `${CAPTAIN_CHAT_PATH}${id ? `/${id}` : ''}`;

const MODE_KEY = 'orvya.captain.mode';
const CHAT_KEY = 'orvya.captain.chat';
const FLOAT_KEY = 'orvya.captain.floating';
const OPEN_KEY = 'orvya.captain.open';

const CaptainChat = lazy(() => import('../chat/CaptainChat'));

function readMode(): CaptainMode {
  try {
    const v = localStorage.getItem(MODE_KEY);
    return v === 'floating' || v === 'full' || v === 'side' ? v : 'side';
  } catch {
    return 'side';
  }
}

function readChat(key: string): string | null {
  try {
    return sessionStorage.getItem(key) || null;
  } catch {
    return null;
  }
}

/** O painel estava aberto nesta aba: atualizar a página volta a ele, com a conversa e a resposta em curso. */
function readOpen(): boolean {
  try {
    return sessionStorage.getItem(OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

const MODES = ['side', 'floating', 'full'] as const;
const HOME_CHOICES = ['open', 'closed'] as const;
const HOME_PATH = '/app/workspace';
/** Abaixo disso o painel cobriria a página ou a deixaria estreita demais para vir aberto sozinho. */
const roomForPanel = () => window.matchMedia?.('(min-width: 1024px)').matches ?? true;

const isFullPath = (pathname: string) =>
  pathname === CAPTAIN_CHAT_PATH || pathname.startsWith(`${CAPTAIN_CHAT_PATH}/`);

export function CaptainAssistantProvider({ children }: { children: ReactNode }) {
  const feature = useCaptainFeature('copilot');
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const onFullRoute = isFullPath(pathname);

  const me = useMe();
  const personal = isNewUser(me.user.id);
  // A conversa é da pessoa naquele escritório: outra conta ou outro escritório nesta aba começa uma nova. Nenhum dos dois muda
  // com o painel montado (a `key` de app/router.tsx).
  const chatKey = `${CHAT_KEY}:${me.user.id}:${me.tenant?.id ?? ''}`;
  const save = useSavePreference();
  const onHome = pathname === HOME_PATH;
  const [mode, setModeState] = useState<CaptainMode>(() =>
    personal ? (readPreference(me.preferences?.widgetsConfig, 'captain_mode', MODES) ?? 'side') : readMode(),
  );
  const [open, setOpen] = useState(readOpen);
  const [started, setStarted] = useState(open);
  const startedRef = useRef(started);
  startedRef.current = started;
  useEffect(() => {
    try {
      if (open) sessionStorage.setItem(OPEN_KEY, '1');
      else sessionStorage.removeItem(OPEN_KEY);
    } catch {
      /* navegação privada */
    }
  }, [open]);
  const [chatId, setChatIdState] = useState<string | null>(() => readChat(chatKey));
  const [request, setRequest] = useState<CaptainRequestEnvelope | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const [widthKey, setWidthKey] = useState(0);
  const [node] = useState<HTMLDivElement | null>(() => {
    if (typeof document === 'undefined') return null;
    const el = document.createElement('div');
    el.className = 'captain-breeze-node';
    return el;
  });

  // Página de onde a pessoa veio, para onde a tela cheia volta ao fechar ou ao trocar para a barra lateral.
  const lastPath = useRef('/app/workspace');
  /** A mesma página, para o contexto das mensagens; nula quando a pessoa entrou no app direto pela tela cheia. */
  const lastPage = useRef<{ pathname: string; search: string } | null>(null);
  useEffect(() => {
    if (onFullRoute) return;
    lastPath.current = `${pathname}${search}`;
    lastPage.current = { pathname, search };
  }, [onFullRoute, pathname, search]);

  // A página na hora de cada envio (e não a de quando a conversa começou): a aberta ao lado do chat ou, na tela cheia, a
  // de onde a pessoa veio, com a atividade que ela tiver aberto por cima do chat.
  const location = useRef({ pathname, search, onFullRoute });
  location.current = { pathname, search, onFullRoute };
  const getPage = useCallback((): PageContext | null => {
    const now = location.current;
    if (!now.onFullRoute) return pageContext(now.pathname, now.search);
    const activity = new URLSearchParams(now.search).get('activity');
    const from = lastPage.current ?? (activity ? { pathname: '/app', search: '' } : null);
    if (!from) return null;
    const params = new URLSearchParams(from.search);
    if (activity) params.set('activity', activity);
    return pageContext(from.pathname, params.toString(), true);
  }, []);

  const onFullRef = useRef(onFullRoute);
  onFullRef.current = onFullRoute;
  const chatIdRef = useRef(chatId);
  chatIdRef.current = chatId;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const persistChat = (id: string | null) => {
    try {
      if (id) sessionStorage.setItem(chatKey, id);
      else sessionStorage.removeItem(chatKey);
    } catch {
      /* navegação privada */
    }
  };

  const setChatId = useCallback(
    (id: string | null, opts?: { replace?: boolean }) => {
      chatIdRef.current = id;
      setChatIdState(id);
      persistChat(id);
      if (onFullRef.current) navigate(chatPath(id), { replace: opts?.replace });
    },
    [navigate],
  );

  const syncFromRoute = useCallback((id: string | null) => {
    setStarted(true);
    if (chatIdRef.current === id) return;
    chatIdRef.current = id;
    setChatIdState(id);
    persistChat(id);
  }, []);

  const personalRef = useRef(personal);
  personalRef.current = personal;
  const onHomeRef = useRef(onHome);
  onHomeRef.current = onHome;
  const openRef = useRef(open);
  openRef.current = open;
  /** Conta nova: o painel vem aberto no Início? Muda quando a pessoa o fecha ou reabre lá. */
  const homeOpen = useRef(
    readPreference(me.preferences?.widgetsConfig, 'captain_home', HOME_CHOICES) !== 'closed',
  );
  const persistHome = (next: boolean) => {
    if (!personalRef.current || !onHomeRef.current || homeOpen.current === next) return;
    homeOpen.current = next;
    save('captain_home', HOME_CHOICES, next ? 'open' : 'closed');
  };
  /** O painel que se abriu sozinho no Início, com a conversa daquele momento: sem uso, ele fecha ao sair de lá. */
  const autoOpened = useRef<{ chat: string | null } | null>(null);
  const settled = useRef(false);
  /** A conversa foi montada por essa abertura: a caixa não pede o foco ao aparecer. */
  const [quiet, setQuiet] = useState(false);
  const ready = feature.usable;
  useEffect(() => {
    if (!personal) return;
    if (!onHome) {
      settled.current = true;
      const auto = autoOpened.current;
      autoOpened.current = null;
      if (auto && !onFullRoute && auto.chat === chatIdRef.current) setOpen(false);
      return;
    }
    if (!ready) return;
    // Ao atualizar a página, o painel aberto no Início continua sendo o que se abriu sozinho.
    const reloaded = !settled.current;
    settled.current = true;
    if (!homeOpen.current || modeRef.current === 'full' || !roomForPanel()) return;
    if (openRef.current && !reloaded) return;
    autoOpened.current = { chat: chatIdRef.current };
    if (!startedRef.current) setQuiet(true);
    setStarted(true);
    setOpen(true);
  }, [personal, onHome, onFullRoute, ready]);

  const persistMode = (next: CaptainMode) => {
    if (personalRef.current && next !== modeRef.current) save('captain_mode', MODES, next);
    modeRef.current = next;
    setModeState(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      /* navegação privada */
    }
  };

  const setMode = useCallback(
    (next: CaptainMode) => {
      persistMode(next);
      setStarted(true);
      if (next === 'full') {
        setOpen(false);
        if (!onFullRef.current) navigate(chatPath(chatIdRef.current));
      } else {
        persistHome(true);
        setOpen(true);
        setFocusKey((k) => k + 1);
        if (onFullRef.current) navigate(lastPath.current);
      }
    },
    [navigate],
  );

  const openCaptain = useCallback(
    (opts: OpenOptions = {}) => {
      const { mode: wanted, chat, resetWidth, ...req } = opts;
      if (resetWidth) {
        sideWidth.save(sideWidth.standard);
        setWidthKey((k) => k + 1);
      }
      if (wanted) persistMode(wanted);
      if (chat !== undefined && chat !== chatIdRef.current) {
        chatIdRef.current = chat;
        setChatIdState(chat);
        persistChat(chat);
      }
      const target = wanted ?? modeRef.current;
      const asks = Object.keys(req).length > 0;
      const fresh = !!(req.prefill || req.send !== undefined || req.skill || req.picker);
      setStarted(true);
      if (asks) setRequest({ ...req, id: Date.now() });
      setFocusKey((k) => k + 1);
      if (target === 'full') {
        setOpen(false);
        navigate(chatPath(fresh ? null : chatIdRef.current));
      } else {
        persistHome(true);
        // Aberto a pedido: segue aberto nas outras páginas.
        autoOpened.current = null;
        setOpen(true);
        if (onFullRef.current) navigate(lastPath.current);
      }
    },
    [navigate],
  );

  const close = useCallback(() => {
    if (onFullRef.current) return navigate(lastPath.current);
    persistHome(false);
    setOpen(false);
  }, [navigate]);

  const panelOpen = open && !onFullRoute && mode !== 'full';
  const isOpen = panelOpen || onFullRoute;
  const clearRequest = useCallback(() => setRequest(null), []);

  const value = useMemo<AssistantContext>(
    () => ({
      available: feature.visible,
      mode,
      open: isOpen,
      panelOpen,
      openCaptain,
      syncFromRoute,
      node,
      widthKey,
    }),
    [feature.visible, mode, isOpen, panelOpen, openCaptain, syncFromRoute, node, widthKey],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      {/* Na página do Orvya IA desenha mesmo desligado: o chat mostra o aviso e o caminho para as configurações. */}
      {(feature.visible || onFullRoute) && started && node && (
        <>
          {createPortal(
            <Suspense fallback={null}>
              <CaptainChat
                // A tela cheia vale enquanto a página dela está aberta.
                mode={onFullRoute ? 'full' : mode === 'full' ? 'side' : mode}
                shown={isOpen}
                chatId={chatId}
                onChatId={setChatId}
                request={request}
                onRequestDone={clearRequest}
                getPage={getPage}
                focusKey={focusKey}
                quiet={quiet}
                onMode={setMode}
                onClose={close}
              />
            </Suspense>,
            node,
          )}
          {feature.visible && panelOpen && mode === 'floating' && <FloatingHost />}
        </>
      )}
    </Ctx.Provider>
  );
}

/** Abrir o Orvya IA, e saber em que modo ele está, de qualquer tela do app. */
export function useCaptainAssistant(): AssistantContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useCaptainAssistant fora do CaptainAssistantProvider');
  return ctx;
}

/** Igual a useCaptainAssistant, mas sem erro fora do provider (telas que também aparecem sem o AppShell). */
export function useOptionalCaptainAssistant(): AssistantContext | null {
  return useContext(Ctx);
}

/** Moldura onde a conversa aparece: o nó fixo do chat entra aqui enquanto ela está montada. */
function Host({ className }: { className?: string }) {
  const { node } = useCaptainAssistant();
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current;
    if (!host || !node) return;
    host.appendChild(node);
    return () => {
      if (node.parentNode === host) host.removeChild(node);
    };
  }, [node]);
  return <div ref={ref} className={cn('captain-breeze-host', className)} />;
}

/**
 * Largura da barra lateral, ajustável arrastando a alça da borda direita, como o menu da tela cheia (17/12/2026, pedido
 * do dono): entre 360 e 720 px, 400 px de partida. Fica no navegador; duplo clique na alça volta ao padrão.
 */
const sideWidth = storedWidth('orvya.captain.side.width', { min: 360, max: 720, standard: 400 });

/**
 * Barra lateral: 400 px (ajustáveis pela borda, de 360 a 720 px) entre o menu e a página, num bloco próprio, a 8 px dela
 * (02/01/2027, pedido do dono). Fica presa abaixo do cabeçalho enquanto a página
 * rola; no celular cobre a tela.
 */
export function CaptainSideDock() {
  const { panelOpen, mode, available, widthKey } = useCaptainAssistant();
  const ia = useAssistantBrand().name;
  const [width, setWidth] = useState(sideWidth.read);
  // O botão do cabeçalho pede a largura padrão, já gravada: a barra a relê, também quando já está aberta.
  useLayoutEffect(() => setWidth(sideWidth.read()), [widthKey]);
  const [resizing, setResizing] = useState(false);
  if (!available || !panelOpen || mode !== 'side') return null;
  return (
    <aside
      aria-label={ia}
      data-resizing={resizing ? '' : undefined}
      style={{ '--captain-side-w': `${width}px` } as CSSProperties}
      className="captain-breeze-dock sticky top-[calc(var(--shell-header-h)+var(--shell-top-offset))] z-30 h-[calc(100dvh-var(--shell-header-h)-var(--shell-top-offset)-var(--shell-bottom-offset))] w-(--captain-side-w) app-block shrink-0 self-start border-border max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:w-auto max-md:border-t"
    >
      <Host className="h-full overflow-clip bg-background md:rounded-(--block-radius)" />
      <EdgeResizer
        store={sideWidth}
        label={`Largura do ${ia}`}
        className="captain-breeze-dock-edge"
        width={width}
        onWidth={setWidth}
        onResizing={setResizing}
      />
    </aside>
  );
}

interface FloatRect {
  x: number;
  y: number | null;
  w: number;
  h: number;
}

const MIN_W = 340;
const MIN_H = 420;

function readFloat(): FloatRect {
  try {
    const v = JSON.parse(localStorage.getItem(FLOAT_KEY) ?? 'null') as FloatRect | null;
    if (v && typeof v.x === 'number' && typeof v.w === 'number' && typeof v.h === 'number') return v;
  } catch {
    /* valor antigo ou navegação privada */
  }
  return { x: 8, y: null, w: 400, h: 680 };
}

/** Flutuante: janela sobre a página (por cima do menu, como no HubSpot), arrastável pelo topo e redimensionável. */
function FloatingHost() {
  const ia = useAssistantBrand().name;
  const [rect, setRect] = useState<FloatRect>(readFloat);
  const [, setViewport] = useState(0);
  useEffect(() => {
    const onResize = () => setViewport((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const drag = useRef<{
    edge: string | null;
    sx: number;
    sy: number;
    start: { left: number; top: number; width: number; height: number };
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const h = Math.min(rect.h, vh - 16);
  const w = Math.min(rect.w, vw - 16);
  const top = Math.min(Math.max(0, rect.y ?? vh - h - 8), Math.max(0, vh - 60));
  const left = Math.min(Math.max(0, rect.x), Math.max(0, vw - 120));

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const edge = target.closest<HTMLElement>('[data-resize]')?.dataset.resize ?? null;
    const handle = target.closest('[data-captain-drag]');
    if (!edge && (!handle || target.closest('button, a, input, textarea, [role=menuitem]'))) return;
    if (e.button !== 0) return;
    drag.current = { edge, sx: e.clientX, sy: e.clientY, start: { left, top, width: w, height: h } };
    box.current?.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    let { left: l, top: t, width: ww, height: hh } = d.start;
    if (!d.edge) {
      l += dx;
      t += dy;
    } else {
      if (d.edge.includes('r')) ww += dx;
      if (d.edge.includes('l')) {
        ww -= dx;
        l += dx;
      }
      if (d.edge.includes('b')) hh += dy;
      if (d.edge.includes('t')) {
        hh -= dy;
        t += dy;
      }
    }
    ww = Math.max(MIN_W, ww);
    hh = Math.max(MIN_H, hh);
    setRect({ x: Math.round(l), y: Math.round(t), w: Math.round(ww), h: Math.round(hh) });
  };
  const onPointerUp = () => {
    if (!drag.current) return;
    drag.current = null;
    setRect((r) => {
      try {
        localStorage.setItem(FLOAT_KEY, JSON.stringify(r));
      } catch {
        /* navegação privada */
      }
      return r;
    });
  };

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={ia}
      data-floating=""
      // Sobre o canto do botão do chat: ele sai enquanto a janela estiver ali (captain-conversation.css).
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{ left, top, width: w, height: h }}
      className="captain-breeze-floating fixed z-50 max-md:inset-2! max-md:h-auto! max-md:w-auto!"
    >
      <Host className="captain-breeze-card h-full" />
      {(['tl', 'tr', 'bl', 'br'] as const).map((edge) => (
        <span
          key={edge}
          aria-hidden
          data-resize={edge}
          className={cn(
            'absolute z-10 size-3.5 max-md:hidden',
            edge === 'tl' && 'top-0 left-0 cursor-nwse-resize',
            edge === 'tr' && 'top-0 right-0 cursor-nesw-resize',
            edge === 'bl' && 'bottom-0 left-0 cursor-nesw-resize',
            edge === 'br' && 'right-0 bottom-0 cursor-nwse-resize',
          )}
        />
      ))}
    </div>,
    document.body,
  );
}

/** Tela cheia: a página /app/captain, com o menu, a conversa e o documento cada um no seu bloco (02/01/2027, pedido do dono). */
export function CaptainFullHost() {
  return (
    <div
      data-full-bleed
      className="h-[calc(100dvh-var(--shell-header-h)-var(--shell-top-offset)-var(--shell-bottom-offset))] min-h-[480px] border-border max-md:border-t"
    >
      <Host className="h-full" />
    </div>
  );
}
