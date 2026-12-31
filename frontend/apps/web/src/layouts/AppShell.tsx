import { ThemeToggle } from '@/components/ThemeToggle';
import { CaptainAssistantProvider, CaptainSideDock } from '@/modules/captain/assistant/CaptainAssistant';
import { CaptainLauncher } from '@/modules/captain/CaptainLauncher';
import { sessionContext } from '@/lib/sessionContext';
import { siteUrl } from '@/lib/siteLinks';
import { supportChat, useSupportChat, useSupportChatState } from '@/lib/supportChat';
import { RecoveryBoundary } from '@/components/RecoveryBoundary';
import { useGlobalNotice } from '@/components/GlobalNoticeBanner';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BellIcon,
  BookOpen,
  BriefcaseIcon,
  CheckIcon,
  CreditCardIcon,
  SearchIcon,
  SupportIcon,
  LogOutIcon,
  MessagesSquare,
  PlusIcon,
  ShieldIcon,
  UserIcon,
} from '@orvya/ui/icons';
import {
  Banner,
  Button,
  COMPACT_HEADER_LOGO_WIDTH,
  CORNER_COUNTER,
  Counter,
  Icon,
  CircleIconButton,
  HEADER_LOGO_OFFSET,
  Logo,
  LogoSymbol,
  PageLoading,
  draftRegistry,
  useConfirm,
  useToast,
} from '@orvya/ui';
import { BackgroundJobsHost } from '@/components/BackgroundJobsHost';
import { cn } from '@orvya/ui/lib/utils';
import { ACTIVITY_TYPE_LABEL, ACTIVITY_TYPES } from '@orvya/shared';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import { useSidebar, SidebarInset } from '@orvya/ui/shadcn/sidebar';
import { HeaderSearch, useMobileHeaderSearch } from '@/components/HeaderSearch';
import { useAlertCounts } from '@/modules/alerts/useAlertCounts';
import { NotificationsPanel } from '@/modules/alerts/NotificationsPanel';
import { useHearingSuggestionAction } from '@/modules/alerts/HearingSuggestions';
import { useSearchActivity, type SearchActivity } from '@/modules/lawsuitSearch/api';
import { Separator } from '@orvya/ui/shadcn/separator';
import { NavigationBack } from '@/components/NavigationBack';
import { api, errorMessage } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useMe, usePerms, useRefreshMe } from '@/lib/auth';
import { useQuickAdd } from '@/app/quickAdd';
import { useAmbientQuickAdd } from '@/app/quickAddContext';
import { ShellMenuTrigger, ShellProvider } from './ShellSidebar';
import { ShellProfileButton, useShellSignOut } from './ShellUser';
import { OfficeNotices, TrialHeaderNotice } from './PlanCard';
import { APP_NAV_ICONS } from './navIcons';
import { MainNavigation } from './MainNavigation';
import { CompletionPromptProvider } from '../modules/activities/ActivityCompletion';

const ActivityOverlayHost = lazy(() => import('../modules/activities/ActivityOverlay'));
const EntryOverlayHost = lazy(() => import('../modules/financial/EntryOverlay'));
const WelcomeOabHost = lazy(() => import('../modules/onboarding/WelcomeOabHost'));
const PhoneHost = lazy(() => import('../modules/onboarding/PhoneHost'));

/**
 * Ponto de situação do Monitor de buscas: azul pulsando com buscas em andamento; entre as concluídas nas últimas 24
 * horas, verde (encontradas), amarelo (encontradas e com falhas) e vermelho (com falha). Fica logo depois do rótulo no
 * menu expandido e sobre o ícone no recuado, como o contador; a situação vai também no nome do item.
 */
const SEARCH_ACTIVITY: Record<NonNullable<SearchActivity>, { dot: string; label: string }> = {
  running: { dot: 'bg-primary-action', label: 'buscas em andamento' },
  found: { dot: 'bg-success', label: 'processos encontrados' },
  partial: { dot: 'bg-warning', label: 'processos encontrados e buscas com falha' },
  failed: { dot: 'bg-destructive', label: 'buscas com falha' },
};

function ActivityDot({ state, className }: { state: NonNullable<SearchActivity>; className?: string }) {
  return (
    <span
      aria-hidden
      data-slot="search-activity"
      data-state={state}
      className={cn('pointer-events-none relative flex size-2.5 shrink-0', className)}
    >
      {/* Em andamento: dois halos defasados e o ponto pulsando, para chamar a atenção. */}
      {state === 'running' && (
        <>
          <span className="absolute -inset-1 inline-flex animate-ping rounded-full bg-primary-action motion-reduce:animate-none" />
          <span className="absolute -inset-0.5 inline-flex animate-ping rounded-full bg-primary-action opacity-60 [animation-delay:500ms] motion-reduce:animate-none" />
        </>
      )}
      <span
        className={cn(
          'relative inline-flex size-2.5 rounded-full ring-2 ring-sidebar',
          SEARCH_ACTIVITY[state].dot,
          state === 'running' && 'animate-pulse motion-reduce:animate-none',
        )}
      />
    </span>
  );
}

/** Ícones do topo (monitor, sino, tema e pesquisa do celular): 22,5 px, na proporção do "+" de 27 px (30/12/2026, pedido do dono). */
const HEADER_ICON_SIZE = '[&_:is(svg,[data-symbol])]:size-[22.5px]!';

/**
 * "Monitor de buscas" na barra superior (desde 09/12/2026; antes, um item do menu lateral): botão só de ícone no mesmo
 * desenho do sino, com o ponto de atividade das buscas no canto, como o contador de não lidas. Some quando o
 * escritório não tem o recurso.
 */
function SearchMonitorButton({ className }: { className?: string }) {
  const perms = usePerms();
  const enabled = perms.feature('lawsuitSearch');
  const activity = useSearchActivity(enabled);
  const { pathname } = useLocation();
  if (!enabled) return null;
  const here = pathname.startsWith('/app/lawsuit-search');
  return (
    <CircleIconButton
      asChild
      label="Monitor de buscas"
      aria-label={activity ? `Monitor de buscas · ${SEARCH_ACTIVITY[activity].label}` : 'Monitor de buscas'}
      className={cn('relative', HEADER_ICON_SIZE, className)}
    >
      <NavLink
        to="/app/lawsuit-search/results"
        aria-current={here ? 'page' : undefined}
        className="no-underline"
      >
        <Icon name={APP_NAV_ICONS.searches} aria-hidden />
        {activity && <ActivityDot state={activity} className="absolute! top-0 right-0 ring-background" />}
      </NavLink>
    </CircleIconButton>
  );
}

function Header() {
  const { open: sidebarOpen, isMobile } = useSidebar();
  const me = useMe();
  const perms = usePerms();
  const location = useLocation();
  const navigate = useNavigate();
  const quickAdd = useQuickAdd();
  const ambient = useAmbientQuickAdd().context;
  const pageContext = ambient?.matterId ? ambient : undefined;
  const toast = useToast();
  const refresh = useRefreshMe();
  const unread = useAlertCounts().data?.unread ?? 0;
  useSupportChat(me.supportChat, me.user);
  const chat = useSupportChatState();
  // Sino: abre o painel de notificações à direita (a página completa fica no rodapé dele).
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const hearing = useHearingSuggestionAction();
  const closeNotifications = useCallback(() => setNotificationsOpen(false), []);
  useEffect(() => {
    setNotificationsOpen(false);
  }, [location.pathname]);
  const signOut = useShellSignOut();
  const confirm = useConfirm();
  const mobileSearch = useMobileHeaderSearch();
  const switchTenant = async (tenantId: string) => {
    if (!(await draftRegistry.requestExit(confirm))) return;
    const id = toast.loading('Trocando de escritório…');
    try {
      await api.post('/auth/switch-tenant', { tenantId });
      sessionContext.approveTransition();
      draftRegistry.discardAll();
      await refresh();
      navigate('/app/workspace');
      toast.success('Escritório alterado.', { id });
    } catch (e) {
      toast.error(errorMessage(e), { id });
    }
  };
  const activityTypes = ACTIVITY_TYPES.filter((type) => perms.canCreateActivity(type));
  const addItems = (
    <>
      <DropdownMenuGroup aria-label="Processos e atendimentos">
        <DropdownMenuItem onSelect={() => quickAdd('MATTER')}>Processo manual</DropdownMenuItem>
        {perms.feature('lawsuitSearch') && (
          <DropdownMenuItem onSelect={() => quickAdd('LAWSUIT_SEARCH')}>
            Processo busca automática
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => quickAdd('CONSULTATION', pageContext)}>
          Atendimento
        </DropdownMenuItem>
      </DropdownMenuGroup>
      {activityTypes.length > 0 && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuGroup aria-label="Atividades">
            {activityTypes.map((type) => (
              <DropdownMenuItem key={type} onSelect={() => quickAdd(type, pageContext)}>
                {ACTIVITY_TYPE_LABEL[type]}
              </DropdownMenuItem>
            ))}
            {pageContext && perms.canCreateActivity('RECORD') && (
              <DropdownMenuItem onSelect={() => quickAdd('RECORD', pageContext)}>Registro</DropdownMenuItem>
            )}
          </DropdownMenuGroup>
        </>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => quickAdd('CONTACT')}>Contato</DropdownMenuItem>
    </>
  );
  return (
    <header
      data-app-header=""
      className={cn(
        // Os botões de ícone do topo ficam sem a borda que têm nas páginas (CircleIconButton).
        '[--circle-border:transparent]',
        'fixed inset-x-0 top-(--shell-top-offset) z-40 flex h-(--shell-header-h) items-center gap-3 max-[400px]:gap-2 border-b border-border bg-background px-4 md:px-6 lg:left-(--shell-sidebar-width) lg:gap-6',
      )}
    >
      <div className={cn('flex shrink-0 items-center gap-2', sidebarOpen && 'lg:hidden')}>
        <ShellMenuTrigger controls="main-navigation" />
        <NavLink
          to="/app/workspace"
          data-slot="logo-link"
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center md:w-24',
            !isMobile && HEADER_LOGO_OFFSET,
          )}
          aria-label="Orvya — Início"
        >
          {isMobile ? <LogoSymbol size={28} /> : <Logo width={COMPACT_HEADER_LOGO_WIDTH} />}
        </NavLink>
      </div>
      {/* A pesquisa e, ao lado dela, o botão do Orvya IA e o teste grátis (a partir de 1280 px; abaixo disso ele volta ao card do menu). */}
      <div className="hidden min-w-0 flex-1 items-center justify-start gap-4 md:flex">
        <HeaderSearch key={me.tenant?.id} className="relative" />
        <div className="-ml-2 flex shrink-0 items-center">
          <CaptainLauncher />
        </div>
        <TrialHeaderNotice className="max-xl:hidden" />
      </div>
      {/* Dias do teste grátis e o Contratar (ou a assinatura que pede ação) ficam no card do fim do menu (OfficeNotices), com o lembrete da OAB por cima. */}
      <div className="ml-auto flex shrink-0 items-center gap-x-2">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* "Adicionar" do cabeçalho: só o "+", no mesmo botão do sino, com o ícone de 27 px e sempre o primeiro da fileira (24/12/2026, pedido do dono; antes, o botão primário
                com texto e seta). Some no celular, onde as ações ficam no menu. */}
            <CircleIconButton
              label="Adicionar"
              title={perms.readOnly ? 'Escritório em modo somente leitura' : 'Adicionar'}
              className="max-md:hidden [&_:is(svg,[data-symbol])]:size-[27px]!"
              disabled={perms.readOnly}
            >
              <PlusIcon />
            </CircleIconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">{addItems}</DropdownMenuContent>
        </DropdownMenu>
        {/* No celular a pesquisa é só um botão: o do Orvya IA fica antes dele. */}
        <div className="flex md:hidden">
          <CaptainLauncher />
        </div>
        <CircleIconButton
          label="Pesquisar no escritório"
          className={cn('md:hidden', HEADER_ICON_SIZE)}
          aria-haspopup="dialog"
          onClick={mobileSearch.show}
        >
          <SearchIcon />
        </CircleIconButton>
        <ThemeToggle className={cn('max-md:hidden', HEADER_ICON_SIZE)} />
        <SearchMonitorButton />
        <CircleIconButton
          label="Notificações"
          aria-label={
            unread ? `Notificações ${unread} ${unread === 1 ? 'não lida' : 'não lidas'}` : 'Notificações'
          }
          aria-current={location.pathname.startsWith('/app/alerts') ? 'page' : undefined}
          aria-haspopup="dialog"
          aria-expanded={notificationsOpen}
          // Havendo não lidas, o mesmo contador dos dias do calendário da área de trabalho (CORNER_COUNTER: cheio, em
          // vermelho, 14 × 15 px, até 99+) no canto do botão; o total também fica no nome acessível.
          className={cn('relative max-md:hidden', HEADER_ICON_SIZE)}
          onClick={() => setNotificationsOpen((v) => !v)}
        >
          <BellIcon />
          {unread > 0 && (
            <span
              aria-hidden
              data-slot="notifications-dot"
              className="pointer-events-none absolute -top-0.5 -right-0.5 z-10 flex"
            >
              <Counter value={unread} tone="danger" solid className={CORNER_COUNTER} />
            </span>
          )}
        </CircleIconButton>
        <Separator orientation="vertical" className="mx-1 h-5 self-center! max-md:hidden" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* Primeiro nome ao lado do ícone; o completo fica no nome acessível, vindo do conteúdo (WCAG 2.5.3). */}
            <ShellProfileButton name={me.user.name} showName />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {isMobile && (
              <>
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger disabled={perms.readOnly}>Adicionar</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent>{addItems}</DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuItem onSelect={() => navigate('/app/alerts')}>
                  <BellIcon />
                  Notificações {unread > 0 && <Counter value={unread} />}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuItem onSelect={() => navigate('/app/profile')}>
              <UserIcon />
              Meu perfil
            </DropdownMenuItem>
            {perms.can('plan.manage') && (
              <DropdownMenuItem onSelect={() => navigate('/app/plan')}>
                <CreditCardIcon />
                Plano de uso
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={() => navigate('/app/support')}>
              <SupportIcon />
              {/* "Suporte" é a conversa, logo abaixo; sem ela, é esta página, dos vídeos e assuntos da ajuda. */}
              {chat.available ? 'Vídeos e dicas' : 'Suporte'}
            </DropdownMenuItem>
            {chat.available && (
              <DropdownMenuItem onSelect={() => supportChat.open()}>
                <MessagesSquare />
                Suporte {chat.unread > 0 && <Counter value={chat.unread} />}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() => window.open(siteUrl('/ajuda'), '_blank', 'noopener,noreferrer')}
            >
              <BookOpen />
              Central de ajuda
            </DropdownMenuItem>
            {me.user.platformRole !== 'NONE' && !me.impersonation && (
              <DropdownMenuItem onSelect={() => navigate('/superadmin')}>
                <ShieldIcon />
                Console Admin
              </DropdownMenuItem>
            )}
            {me.memberships.length > 1 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  {me.memberships.map((m) => (
                    <DropdownMenuItem
                      key={m.tenantId}
                      disabled={m.tenantId === me.tenant?.id}
                      onSelect={() => void switchTenant(m.tenantId)}
                    >
                      {m.tenantId === me.tenant?.id ? <CheckIcon /> : <BriefcaseIcon />}
                      {m.tenantName}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
              </>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void signOut()}>
              <LogOutIcon />
              Sair
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {mobileSearch.dialog}
      <NotificationsPanel
        open={notificationsOpen}
        onClose={closeNotifications}
        onHearingSuggestion={(alert, suggestion) => {
          closeNotifications();
          hearing.open(alert, suggestion);
        }}
      />
      {hearing.element}
    </header>
  );
}

function TopBanners() {
  const confirm = useConfirm();
  const me = useMe();
  const navigate = useNavigate();
  const refresh = useRefreshMe();
  const toast = useToast();
  return (
    <>
      {me.impersonation && (
        <Banner
          tone="warning"
          className="mb-4"
          title={`Você está acessando "${me.tenant?.name}" como Super Admin${me.impersonation.mode === 'READ_ONLY' ? ' (somente leitura)' : ''}`}
          action={
            <Button
              size="sm"
              onClick={async () => {
                if (!(await draftRegistry.requestExit(confirm))) return;
                const id = toast.loading('Encerrando o acesso ao escritório…');
                try {
                  const r = await api.switchSession<{ redirectTo?: string } | undefined>(
                    '/superadmin/impersonation/end',
                  );
                  draftRegistry.discardAll();
                  await refresh();
                  navigate(r?.redirectTo ?? '/superadmin/accounts');
                  toast.success('Acesso encerrado. Você voltou ao painel.', { id });
                } catch (e) {
                  toast.error(errorMessage(e), { id });
                }
              }}
            >
              Voltar ao painel
            </Button>
          }
        >
          Todas as ações são registradas na auditoria. Sessão expira em {dateTime(me.impersonation.endsAt)}.
        </Banner>
      )}
      {me.tenant?.readOnly && !me.impersonation && (
        <Banner
          tone="warning"
          className="mb-4"
          title="Escritório em modo somente leitura"
          action={
            <Button size="sm" onClick={() => navigate('/app/plan')}>
              Regularizar assinatura
            </Button>
          }
        >
          {me.tenant.status === 'TRIAL'
            ? 'O período de teste terminou. Contrate um plano para continuar usando o Orvya.'
            : 'A assinatura está suspensa ou cancelada. Regularize o pagamento para voltar a editar.'}
        </Banner>
      )}
    </>
  );
}

export function AppShell() {
  const notice = useGlobalNotice();
  return (
    <ShellProvider headerHeight="3rem" topOffset={notice.height}>
      <CompletionPromptProvider>
        <CaptainAssistantProvider>
          <a className="skip-link" href="#conteudo">
            Pular para o conteúdo
          </a>
          {notice.banner}
          <Header />
          {/* `data-shell-row`: com o Orvya IA acoplado (CaptainSideDock), a página vira um cartão com a mesma margem do chat
            (styles/captain-assistant.css). */}
          <div
            data-shell-row=""
            className="flex flex-1 pt-[calc(var(--shell-header-h)+var(--shell-top-offset))]"
          >
            <MainNavigation />
            <CaptainSideDock />
            {/* Página de altura total (`data-full-bleed`, ex.: o chat do Orvya IA): sem o espaçamento das demais, que têm
                28 px nas laterais (16 px no celular) e 12 px em cima e embaixo (31/12/2026, pedido do dono). */}
            <SidebarInset id="conteudo" className="min-w-0 px-4 py-3 md:px-7 has-[[data-full-bleed]]:p-0">
              <div className="flex min-w-0 flex-1 flex-col">
                <TopBanners />
                <NavigationBack />
                {/* `data-fill-page`: a parte da página que ocupa o que sobra da altura (o quadro do Kanban). */}
                <div
                  data-page-content
                  className="has-[>[data-fill-page]]:flex has-[>[data-fill-page]]:flex-1 has-[>[data-fill-page]]:flex-col has-[>[data-slot=loading]]:flex has-[>[data-slot=loading]]:flex-1 has-[>[data-slot=loading]]:items-center has-[>[data-slot=loading]]:justify-center"
                >
                  <RecoveryBoundary>
                    <Suspense fallback={<PageLoading />}>
                      <Outlet />
                    </Suspense>
                  </RecoveryBoundary>
                </div>
              </div>
            </SidebarInset>
          </div>
          <BackgroundJobsHost />
          <Suspense fallback={null}>
            <ActivityOverlayHost />
            <EntryOverlayHost />
            <WelcomeOabHost />
            <PhoneHost />
          </Suspense>
        </CaptainAssistantProvider>
      </CompletionPromptProvider>
    </ShellProvider>
  );
}
