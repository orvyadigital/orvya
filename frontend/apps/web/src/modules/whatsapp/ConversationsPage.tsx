import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { EmptyState, Icon, IconButton, IconSetProvider, Modal, PageLoading, PageTitle } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { ErrorCard } from '@/components/ErrorCard';
import { usePerms } from '@/lib/auth';
import { useStoredFlag } from '@/lib/storedFlag';
import { useMediaQuery } from '@/modules/matters/useMediaQuery';
import NotFoundPage from '@/pages/NotFoundPage';
import { useConnections, useWhatsAppEnabled, useWhatsAppSummary, type Connection, type Summary } from './api';
import { ConnectionModal } from './ConnectionModal';
import { ConnectOptions } from './ConnectWhatsApp';
import { ConversationList } from './ConversationList';
import { WHATSAPP_ICONS } from './icons';
import { useListState, view, type ListState } from './inbox';
import { InboxCommandsProvider } from './InboxCommands';
import { InboxNav } from './InboxNav';
import { ListResizer, readListWidth } from './ListResizer';
import { canSend, NewConversationPanel } from './NewConversationPanel';
import { NotificationsPanel } from './NotificationsPanel';
import { OpenConversation } from './OpenConversation';
import { QuickRepliesPanel } from './QuickRepliesPanel';

/** Conversas: as caixas, a lista, a conversa e os dados do contato, cada um no seu painel. */
export default function ConversationsPage() {
  const enabled = useWhatsAppEnabled();
  const summary = useWhatsAppSummary();
  // Fica aqui, e não em `NoNumbers`: com o primeiro número conectado, a tela já vira a caixa de entrada.
  const [connected, setConnected] = useState<Connection | null>(null);
  if (!enabled) return <NotFoundPage />;
  // Com a tela já aberta, a falha de uma atualização não a derruba: levaria junto o texto, os anexos e o áudio da caixa.
  if (summary.isError && !summary.data)
    return <ErrorCard error={summary.error} onRetry={() => summary.refetch()} />;
  if (!summary.data) return <PageLoading label="Carregando conversas" />;
  return (
    <>
      {summary.data.connections.length ? (
        <IconSetProvider value={WHATSAPP_ICONS}>
          <Inbox summary={summary.data} />
        </IconSetProvider>
      ) : (
        <NoNumbers onConnected={setConnected} />
      )}
      {connected && <ConnectionModal connection={connected} fresh onClose={() => setConnected(null)} />}
    </>
  );
}

function NoNumbers({ onConnected }: { onConnected: (connection: Connection) => void }) {
  const admin = usePerms().can('admin.access');
  const overview = useConnections(admin);
  if (!admin)
    return (
      <EmptyState
        level={1}
        title="Nenhum número liberado para você"
        description="Peça a um administrador para incluir você em um número de WhatsApp."
      />
    );
  if (overview.isError && !overview.data)
    return <ErrorCard error={overview.error} onRetry={() => overview.refetch()} />;
  if (!overview.data) return <PageLoading label="Carregando conexões" />;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 py-6 md:py-12">
      <div className="text-center">
        <PageTitle className="m-0 text-xl leading-7 font-semibold">
          Conecte o WhatsApp do escritório
        </PageTitle>
        <p className="m-0 mt-1 text-sm text-muted-foreground">
          As conversas com os clientes ficam aqui, ligadas aos contatos e aos processos.
        </p>
      </div>
      <ConnectOptions heading="h2" overview={overview.data} onConnected={onConnected} />
    </div>
  );
}

/** Larguras dos painéis, com os 8 px entre eles: o que não cabe abre em gaveta. */
const NAV_WITH = 900;
const DETAILS = 328;
const LIST_AND_THREAD = 648;
const NAV = 244;

/** Largura do elemento na tela; antes da primeira medida, a de um computador. */
function useWidth(ref: RefObject<HTMLElement | null>) {
  const [width, setWidth] = useState(1440);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => el.clientWidth && setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

function Inbox({ summary }: { summary: Summary }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const perms = usePerms();
  const { state: saved, search, setState } = useListState();
  const desktop = useMediaQuery('(min-width: 1024px)');
  // No celular, sempre em lista: a tabela não cabe.
  const state = { ...saved, table: saved.table && desktop };
  const root = useRef<HTMLDivElement>(null);
  const width = useWidth(root);
  // O que está no lugar da lista.
  const [panel, setPanel] = useState<'new' | 'notifications' | null>(null);
  const [replies, setReplies] = useState(false);
  const [searching, setSearching] = useState(false);
  const [navOpen, setNavOpen] = useStoredFlag('orvya.whatsapp.nav', true);
  const [drawer, setDrawer] = useState(false);
  const [listWidth, setListWidth] = useState(readListWidth);
  const menu = useRef<HTMLButtonElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const navFits = desktop && width >= NAV_WITH;
  const navShown = navOpen && navFits;
  const detailsFit = desktop && !state.table && width >= LIST_AND_THREAD + DETAILS + (navShown ? NAV : 0);
  const linkTo = (target: string) => `/app/crm/conversas/${target}${search}`;
  const back = () => navigate(`/app/crm/conversas${search}`);
  const canCreate = !perms.readOnly && perms.can('records.create') && summary.connections.some(canSend);
  const starting = panel === 'new' && canCreate;
  const closePanel = () => {
    const opener = panel === 'new' ? add : menu;
    setPanel(null);
    requestAnimationFrame(() => opener.current?.focus());
  };
  const go = (patch: Partial<ListState>) => {
    setState(patch);
    setSearching(false);
    setDrawer(false);
    setPanel(null);
  };
  const startNew = canCreate
    ? () => {
        setDrawer(false);
        setPanel('new');
      }
    : undefined;
  const nav = (inDrawer: boolean) => (
    <InboxNav
      summary={summary}
      state={state}
      onGo={go}
      onSearch={() => {
        go(view({}));
        setSearching(true);
      }}
      onNew={startNew}
      addRef={add}
      menuRef={menu}
      onNotifications={() => {
        setDrawer(false);
        setPanel('notifications');
      }}
      onReplies={() => {
        setDrawer(false);
        setReplies(true);
      }}
      onClose={inDrawer ? () => setDrawer(false) : undefined}
    />
  );
  const conversation = id && (
    <OpenConversation
      key={id}
      id={id}
      summary={summary}
      detailsFit={detailsFit}
      over={state.table}
      back={back}
      openOther={(other) => navigate(linkTo(other))}
    />
  );
  return (
    <InboxCommandsProvider summary={summary} go={go} onNew={startNew}>
      <div
        ref={root}
        data-full-bleed
        className="captain-chat wa-chat wa-inbox h-[calc(100dvh-var(--shell-header-h)-var(--shell-top-offset)-var(--shell-bottom-offset))] min-h-[480px] min-w-0"
      >
        {navShown && (
          <aside aria-label="Caixas de entrada" className="wa-panel wa-nav">
            {nav(false)}
          </aside>
        )}
        <aside
          aria-label="Lista de conversas"
          className={cn('wa-panel', state.table ? 'wa-list-table' : 'wa-list', id && 'max-lg:hidden')}
          style={
            listWidth === null || state.table
              ? undefined
              : ({ '--wa-list-w': `${listWidth}px` } as CSSProperties)
          }
        >
          {panel === 'notifications' ? (
            <NotificationsPanel onBack={closePanel} />
          ) : starting ? (
            <NewConversationPanel
              connections={summary.connections}
              preferred={state.connectionId}
              onBack={closePanel}
              onOpen={(opened) => {
                setPanel(null);
                navigate(linkTo(opened));
              }}
            />
          ) : (
            <ConversationList
              // Trocar de caixa desmarca o que estava escolhido.
              key={[
                state.box,
                state.status,
                state.tagId,
                state.assignedToId,
                state.teamId,
                state.connectionId,
              ].join()}
              summary={summary}
              state={state}
              onState={setState}
              current={id}
              linkTo={linkTo}
              onDeleted={(deleted) => {
                if (deleted === id) back();
              }}
              searching={searching}
              onSearching={setSearching}
              lead={
                <IconButton
                  label={navShown ? 'Recolher as caixas' : 'Mostrar as caixas'}
                  variant="ghost"
                  className="no-fill wa-tool"
                  onClick={() => (navFits ? setNavOpen(!navShown) : setDrawer(true))}
                >
                  <Icon name="sidebar" />
                </IconButton>
              }
              trail={
                !navShown &&
                startNew && (
                  <IconButton
                    ref={add}
                    label="Nova conversa"
                    variant="ghost"
                    className="no-fill wa-tool"
                    onClick={startNew}
                  >
                    <Icon name="plus" />
                  </IconButton>
                )
              }
            />
          )}
        </aside>
        {!state.table && <ListResizer width={listWidth} onWidth={setListWidth} />}
        {/* A conversa fica no mesmo lugar em lista e em tabela: recriada, ela perderia o áudio em gravação e a citação. */}
        {conversation ? (
          <div className={state.table ? 'wa-over' : 'contents'}>{conversation}</div>
        ) : (
          !state.table && (
            <div className="wa-panel wa-thread items-center justify-center max-lg:hidden">
              <EmptyState compact title="Escolha uma conversa" description="Ctrl+K mostra os comandos." />
            </div>
          )
        )}
        {drawer && (
          <Modal
            open
            placement="drawer"
            size="narrow"
            headless
            unpadded
            className="wa-dialog wa-drawer"
            onClose={() => setDrawer(false)}
            title="Caixa de entrada"
          >
            <div className="flex h-full min-h-0 flex-col">{nav(true)}</div>
          </Modal>
        )}
        {replies && <QuickRepliesPanel initial={null} onClose={() => setReplies(false)} />}
      </div>
    </InboxCommandsProvider>
  );
}
