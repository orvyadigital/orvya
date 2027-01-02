import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ACTIVITY_TYPE_LABEL, ACTIVITY_TYPES } from '@orvya/shared';
import {
  Banner,
  Button,
  CORNER_COUNTER,
  Counter,
  draftRegistry,
  Icon,
  IconButton,
  PageLoading,
  useConfirm,
  useToast,
  useToastPosition,
} from '@orvya/ui';
import { BellIcon, PlusIcon, SearchIcon } from '@orvya/ui/icons';
import { cn } from '@orvya/ui/lib/utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@orvya/ui/shadcn/dropdown-menu';
import { SidebarTrigger, useSidebar } from '@orvya/ui/shadcn/sidebar';
import { useQuickAdd } from '@/app/quickAdd';
import { useAmbientQuickAdd } from '@/app/quickAddContext';
import { BackgroundJobsHost } from '@/components/BackgroundJobsHost';
import { useGlobalNotice } from '@/components/GlobalNoticeBanner';
import { HeaderSearch, useMobileHeaderSearch } from '@/components/HeaderSearch';
import { NavigationBack } from '@/components/NavigationBack';
import { RecoveryBoundary } from '@/components/RecoveryBoundary';
import { api, errorMessage } from '@/lib/api';
import { useMe, usePerms, useRefreshMe } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { useShell } from '@/lib/shell';
import { useHearingSuggestionAction } from '@/modules/alerts/HearingSuggestions';
import { NotificationsPanel } from '@/modules/alerts/NotificationsPanel';
import { useAlertCounts } from '@/modules/alerts/useAlertCounts';
import { CaptainAssistantProvider, CaptainSideDock } from '@/modules/captain/assistant/CaptainAssistant';
import { CaptainLauncher } from '@/modules/captain/CaptainLauncher';
import { useMarkInside } from '@/modules/firstSteps/AppEntry';
import { useSearchActivity, type SearchActivity } from '@/modules/lawsuitSearch/api';
import { CompletionPromptProvider } from '../modules/activities/ActivityCompletion';
import { MainNavigation } from './MainNavigation';
import { APP_NAV_ICONS } from './navIcons';
import { TrialHeaderNotice } from './PlanCard';
import { ShellProvider } from './ShellSidebar';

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

/**
 * "Monitor de buscas" na barra superior (desde 09/12/2026; antes, um item do menu lateral): botão só de ícone no mesmo
 * desenho do sino, com o ponto de atividade das buscas no canto, como o contador de não lidas. Some quando o
 * escritório não tem o recurso.
 */
function SearchMonitorButton() {
  const perms = usePerms();
  const enabled = perms.feature('lawsuitSearch');
  const activity = useSearchActivity(enabled);
  const { pathname } = useLocation();
  if (!enabled) return null;
  const here = pathname.startsWith('/app/lawsuit-search');
  return (
    <IconButton
      asChild
      label="Monitor de buscas"
      aria-label={activity ? `Monitor de buscas · ${SEARCH_ACTIVITY[activity].label}` : 'Monitor de buscas'}
      className="relative"
    >
      <NavLink
        to="/app/lawsuit-search/results"
        aria-current={here ? 'page' : undefined}
        className="no-underline"
      >
        <Icon name={APP_NAV_ICONS.searches} aria-hidden />
        {activity && (
          <ActivityDot
            state={activity}
            className="absolute! -top-0.5 -right-0.5 ring-background md:ring-(--sa-sidebar)"
          />
        )}
      </NavLink>
    </IconButton>
  );
}

/** "Adicionar": processo, busca, atendimento, atividades e contato, já com o processo da página aberta. */
function AddMenu() {
  const perms = usePerms();
  const quickAdd = useQuickAdd();
  const ambient = useAmbientQuickAdd().context;
  const pageContext = ambient?.matterId ? ambient : undefined;
  const activityTypes = ACTIVITY_TYPES.filter((type) => perms.canCreateActivity(type));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          label="Adicionar"
          title={perms.readOnly ? 'Escritório em modo somente leitura' : 'Adicionar'}
          disabled={perms.readOnly}
        >
          <PlusIcon />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Sino: abre o painel de notificações à direita (a página completa fica no rodapé dele). */
function NotificationsBell() {
  const { pathname } = useLocation();
  const unread = useAlertCounts().data?.unread ?? 0;
  const [open, setOpen] = useState(false);
  const hearing = useHearingSuggestionAction();
  const close = useCallback(() => setOpen(false), []);
  useEffect(() => {
    setOpen(false);
  }, [pathname]);
  return (
    <>
      <IconButton
        label="Notificações"
        aria-label={
          unread ? `Notificações ${unread} ${unread === 1 ? 'não lida' : 'não lidas'}` : 'Notificações'
        }
        aria-current={pathname.startsWith('/app/alerts') ? 'page' : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="relative"
        onClick={() => setOpen((v) => !v)}
      >
        <BellIcon />
        {/* Havendo não lidas, o contador em vermelho no canto (até 99+); o total também fica no nome acessível. */}
        {unread > 0 && (
          <span
            aria-hidden
            data-slot="notifications-dot"
            className="pointer-events-none absolute -top-0.5 -right-0.5 z-10 flex"
          >
            <Counter value={unread} tone="danger" solid className={CORNER_COUNTER} />
          </span>
        )}
      </IconButton>
      <NotificationsPanel
        open={open}
        onClose={close}
        onHearingSuggestion={(alert, suggestion) => {
          close();
          hearing.open(alert, suggestion);
        }}
      />
      {hearing.element}
    </>
  );
}

/**
 * Barra do topo, por dentro do painel e presa a ele, como a do Console admin: o botão do menu e, à direita, o teste grátis (a
 * partir de 1280 px; abaixo disso, no card do menu), o Orvya IA, antes da pesquisa (01/01/2027, pedido do dono), a pesquisa,
 * o "Adicionar", o Monitor de buscas e o sino. A conta fica no pé do menu. No celular, a pesquisa é só um botão.
 * Sem a trilha desde 01/01/2027 (pedido do dono): quem diz onde a pessoa está são o título da página e o menu.
 */
function Header() {
  const me = useMe();
  const { open, openMobile, isMobile } = useSidebar();
  const mobileSearch = useMobileHeaderSearch();
  const menuLabel = isMobile ? 'Abrir menu' : open ? 'Recolher menu' : 'Expandir menu';
  return (
    <header
      data-app-header=""
      data-slot="console-header"
      className="sticky top-(--shell-top-offset)! z-40 flex h-12 shrink-0 items-center gap-2 bg-background px-4 md:h-8 md:px-0"
    >
      <SidebarTrigger
        className="mr-auto -ml-1 md:mx-0"
        aria-label={menuLabel}
        title={menuLabel}
        aria-controls="main-navigation"
        aria-expanded={isMobile ? openMobile : open}
      />
      {/* A pesquisa à esquerda e, junto dela, o Orvya IA (02/01/2027, pedido do dono); o resto, à direita. */}
      <HeaderSearch key={me.tenant?.id} className="max-md:hidden md:w-56 lg:w-72" />
      <CaptainLauncher />
      <TrialHeaderNotice className="max-xl:hidden md:ml-auto" />
      <div className="flex shrink-0 items-center gap-1 md:ml-auto xl:[[data-slot=trial-notice]+&]:ml-0">
        <IconButton
          label="Pesquisar no escritório"
          className="md:hidden"
          aria-haspopup="dialog"
          onClick={mobileSearch.show}
        >
          <SearchIcon />
        </IconButton>
        <AddMenu />
        <SearchMonitorButton />
        <NotificationsBell />
      </div>
      {mobileSearch.dialog}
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

/**
 * Moldura do app dos escritórios, a mesma do Console admin (01/01/2027, pedido do dono): o menu no cinza do fundo e, ao
 * lado, um painel arredondado com a barra do topo, o chat do Orvya IA acoplado e a página. O desenho está em
 * styles/rhea.css, e as cores, as do app, em styles/app-rhea.css.
 */
export function AppShell() {
  useShell('app');
  // Criação e edição abrem em gavetas à direita: os avisos ficam no canto inferior esquerdo, sem cobrir o rodapé delas.
  useToastPosition('bottom-left');
  const notice = useGlobalNotice();
  useMarkInside();
  return (
    <ShellProvider noticeHeight={notice.height}>
      <CompletionPromptProvider>
        <CaptainAssistantProvider>
          <a className="skip-link" href="#conteudo">
            Pular para o conteúdo
          </a>
          {notice.banner}
          <MainNavigation />
          {/* A partir de 768 px, cada parte é um bloco solto sobre o fundo do menu, a 8 px das outras (02/01/2027, pedido do dono,
              como na Intercom): a página e o que ela tiver ao lado. Os botões da barra do topo ficam soltos sobre o fundo. O desenho está em app-rhea.css. */}
          <div
            data-slot="console-panel"
            className="relative flex min-w-0 flex-1 flex-col bg-background md:min-h-[calc(100dvh-var(--shell-top-offset)-var(--shell-bottom-offset))]!"
          >
            <Header />
            {/* `data-shell-row`: a página e, à esquerda dela, o Orvya IA acoplado (CaptainSideDock). */}
            <div data-shell-row="" className="flex min-w-0 flex-1 md:mt-2 md:gap-2">
              <CaptainSideDock />
              {/* A página que se divide em blocos (`data-full-bleed`, de altura total, e `data-blocks`) desenha os dela. */}
              <main
                id="conteudo"
                tabIndex={-1}
                data-slot="page-block"
                className="relative flex min-w-0 flex-1 flex-col outline-none"
              >
                <div className="mx-auto flex w-full max-w-[120rem] min-w-0 flex-1 flex-col px-4 pt-1 pb-6 has-[[data-blocks]]:max-w-none has-[[data-blocks]]:p-0 has-[[data-fill-page]]:max-w-none has-[[data-full-bleed]]:max-w-none has-[[data-full-bleed]]:p-0 md:px-6 md:pt-5">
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
              </main>
            </div>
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
