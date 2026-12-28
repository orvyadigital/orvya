import { useId, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Badge,
  Banner,
  Button,
  Dropdown,
  EmptyState,
  Icon,
  IconButton,
  Modal,
  PageLoading,
  Skeleton,
  Tooltip,
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { ErrorCard } from '@/components/ErrorCard';
import { ApiError } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useMediaQuery } from '@/modules/matters/useMediaQuery';
import NotFoundPage from '@/pages/NotFoundPage';
import { useConversation, useWhatsAppEnabled, useWhatsAppSummary, type Summary } from './api';
import { ContactAvatar } from './ContactAvatar';
import { ContactPanel, useUpdateConversation } from './ContactPanel';
import { BOXES, ConversationList, type ListState } from './ConversationList';
import { canStart, NewConversationModal } from './NewConversationModal';
import { NotificationsPanel } from './NotificationsPanel';
import { QuickRepliesPanel, type ReplyDraft } from './QuickRepliesPanel';
import { Thread } from './Thread';

const WIDE = '(min-width: 1280px)';

/** CRM › WhatsApp: a lista à esquerda, a conversa no meio e, quando a pessoa abre, os dados do contato à direita. */
export default function ConversationsPage() {
  const enabled = useWhatsAppEnabled();
  const summary = useWhatsAppSummary();
  if (!enabled) return <NotFoundPage />;
  if (summary.isError) return <ErrorCard error={summary.error} onRetry={() => summary.refetch()} />;
  if (!summary.data) return <PageLoading label="Carregando conversas" />;
  if (!summary.data.connections.length) return <NoNumbers />;
  return <Inbox summary={summary.data} />;
}

function NoNumbers() {
  const perms = usePerms();
  const navigate = useNavigate();
  const admin = perms.can('admin.access');
  return (
    <EmptyState
      level={1}
      title={admin ? 'Conecte o WhatsApp do escritório' : 'Nenhum número liberado para você'}
      description={
        admin
          ? 'As conversas com os clientes ficam aqui, ligadas aos contatos e aos processos.'
          : 'Peça a um administrador para incluir você em um número de WhatsApp.'
      }
      action={
        admin && <Button onClick={() => navigate('/app/integrations/whatsapp')}>Conectar WhatsApp</Button>
      }
    />
  );
}

function Inbox({ summary }: { summary: Summary }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const perms = usePerms();
  const [params, setParams] = useSearchParams();
  const [starting, setStarting] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const menu = useRef<HTMLButtonElement | null>(null);
  const box = BOXES.find((b) => b.value === params.get('caixa'))?.value ?? 'ALL';
  const state: ListState = {
    box,
    tagId: params.get('lista') ?? '',
    q: params.get('q') ?? '',
    connectionId: params.get('numero') ?? '',
  };
  const onState = (patch: Partial<ListState>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        const names = { box: 'caixa', tagId: 'lista', q: 'q', connectionId: 'numero' } as const;
        for (const [key, value] of Object.entries(patch)) {
          const name = names[key as keyof ListState];
          if (value && value !== 'ALL') next.set(name, value);
          else next.delete(name);
        }
        return next;
      },
      { replace: true },
    );
  const search = params.toString() ? `?${params}` : '';
  const linkTo = (target: string) => `/app/crm/conversas/${target}${search}`;
  const canCreate = !perms.readOnly && perms.can('records.create') && summary.connections.some(canStart);
  return (
    <div
      data-full-bleed
      className="captain-chat wa-chat flex h-[calc(100dvh-var(--shell-header-h)-var(--shell-top-offset))] min-h-[480px] min-w-0 bg-background"
    >
      <aside
        aria-label="Lista de conversas"
        className={cn(
          'flex min-h-0 w-full shrink-0 flex-col border-border lg:w-[300px] lg:border-r 2xl:w-[340px]',
          id && 'max-lg:hidden',
        )}
      >
        {notifications && (
          <NotificationsPanel
            onBack={() => {
              setNotifications(false);
              requestAnimationFrame(() => menu.current?.focus());
            }}
          />
        )}
        <div className={cn('flex min-h-14 items-center gap-0.5 pr-2 pl-4', notifications && 'hidden')}>
          <h1 className="m-0 min-w-0 flex-1 truncate font-heading text-[18px]">Conversas</h1>
          {canCreate && (
            <IconButton
              label="Nova conversa"
              variant="ghost"
              className="no-fill rounded-full!"
              onClick={() => setStarting(true)}
            >
              <Icon name="pen-to-square" />
            </IconButton>
          )}
          <Dropdown
            align="end"
            trigger={(p) => (
              <IconButton
                {...p}
                ref={(node) => {
                  p.ref.current = node;
                  menu.current = node;
                }}
                label="Menu das conversas"
                variant="ghost"
                className="no-fill rounded-full!"
              >
                <Icon name="ellipsis-v" />
              </IconButton>
            )}
            items={[
              {
                label: 'Notificações',
                icon: <Icon name="bell" />,
                onClick: () => setNotifications(true),
              },
              {
                label: 'Números de WhatsApp',
                icon: <Icon name="cog" />,
                hidden: !perms.can('admin.access'),
                onClick: () => navigate('/app/integrations/whatsapp'),
              },
            ]}
          />
        </div>
        {!notifications && (
          <ConversationList
            summary={summary}
            state={state}
            onState={onState}
            current={id}
            linkTo={linkTo}
            onDeleted={(deleted) => {
              if (deleted === id) navigate(`/app/crm/conversas${search}`);
            }}
          />
        )}
      </aside>
      {id ? (
        <OpenConversation
          key={id}
          id={id}
          summary={summary}
          back={() => navigate(`/app/crm/conversas${search}`)}
          openOther={(other) => navigate(linkTo(other))}
        />
      ) : (
        <div className="hidden flex-1 items-center justify-center lg:flex">
          <EmptyState compact title="Escolha uma conversa" />
        </div>
      )}
      {starting && (
        <NewConversationModal
          connections={summary.connections}
          onClose={() => setStarting(false)}
          onOpen={(opened) => {
            setStarting(false);
            navigate(linkTo(opened));
          }}
        />
      )}
    </div>
  );
}

function OpenConversation({
  id,
  summary,
  back,
  openOther,
}: {
  id: string;
  summary: Summary;
  back: () => void;
  openOther: (id: string) => void;
}) {
  const perms = usePerms();
  const detail = useConversation(id);
  const update = useUpdateConversation(id);
  const wide = useMediaQuery(WIDE);
  // Começa sempre recolhido, em cada conversa: abre pelo avatar, pelo nome ou pelo botão do cabeçalho.
  const [panel, setPanel] = useState(false);
  const panelId = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const [templates, setTemplates] = useState(false);
  const [replies, setReplies] = useState<{ draft: ReplyDraft | null } | null>(null);
  const c = detail.data;
  const connection = summary.connections.find((x) => x.id === c?.connectionId);

  if (detail.isError)
    return (
      <div className="flex-1 p-6">
        {detail.error instanceof ApiError && detail.error.status === 404 ? (
          <EmptyState
            title="Conversa não encontrada"
            description="Ela pode ser de um número que você não atende."
            action={<Button onClick={back}>Ver conversas</Button>}
          />
        ) : (
          <ErrorCard error={detail.error} onRetry={() => detail.refetch()} />
        )}
      </div>
    );
  if (!c)
    return (
      <div className="flex-1 p-6">
        <Skeleton count={6} height={48} />
      </div>
    );
  const canEdit = !perms.readOnly && perms.can('records.create');
  const contactPanel = <ContactPanel conversation={c} aiMode={connection?.aiMode ?? 'OFF'} />;
  return (
    <>
      <section aria-label={`Conversa com ${c.name}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 items-center gap-2 border-b border-border px-3">
          <IconButton
            label="Voltar para a lista"
            variant="ghost"
            size="icon-sm"
            className="lg:hidden"
            onClick={back}
          >
            <Icon name="arrow-left" />
          </IconButton>
          {/* O botão é o nome, e a área de clique dele cobre o avatar e a linha de baixo. */}
          <div className="relative flex min-w-0 flex-1 items-center gap-2.5 px-1.5 py-1">
            <ContactAvatar conversation={c} />
            <div className="min-w-0 flex-1">
              <h2 className="m-0 flex min-w-0 text-sm font-medium">
                <Tooltip content="Dados do contato">
                  <button
                    ref={opener}
                    type="button"
                    aria-expanded={panel}
                    aria-controls={panel && wide ? panelId : undefined}
                    onClick={() => setPanel(!panel)}
                    className="no-fill min-w-0 cursor-pointer truncate bg-transparent p-0 text-left outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-ring"
                  >
                    {c.name}
                  </button>
                </Tooltip>
              </h2>
              <p className="m-0 truncate text-xs text-muted-foreground">
                {[
                  c.phone !== c.name && c.phone,
                  summary.connections.length > 1 && connection?.name,
                  c.assignedTo?.name,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
          {c.status === 'CLOSED' && <Badge tone="neutral">Arquivada</Badge>}
          {canEdit && (
            <Button
              size="sm"
              variant="outline"
              loading={update.isPending}
              onClick={() => update.mutate({ status: c.status === 'OPEN' ? 'CLOSED' : 'OPEN' })}
            >
              {c.status === 'OPEN' ? 'Arquivar' : 'Desarquivar'}
            </Button>
          )}
          <IconButton
            label="Dados do contato"
            aria-pressed={panel}
            variant="ghost"
            className="no-fill rounded-full!"
            onClick={() => setPanel(!panel)}
          >
            <Icon name="user" />
          </IconButton>
          {canEdit && (
            <Dropdown
              align="end"
              trigger={(p) => (
                <IconButton {...p} label="Mais opções" variant="ghost" className="no-fill rounded-full!">
                  <Icon name="ellipsis-v" />
                </IconButton>
              )}
              items={[
                {
                  label: 'Enviar modelo',
                  icon: <Icon name="file-alt" />,
                  disabled: c.blocked || !connection || !canStart(connection),
                  onClick: () => setTemplates(true),
                },
                {
                  label: 'Respostas rápidas',
                  icon: <Icon name="bolt" />,
                  onClick: () => setReplies({ draft: null }),
                },
              ]}
            />
          )}
        </header>
        {c.handoffReason && (
          <Banner tone="warning" className="m-3 mb-0" title="O Orvya IA passou esta conversa para a equipe">
            {c.handoffReason}
          </Banner>
        )}
        <Thread
          conversation={c}
          summary={summary}
          templates={templates}
          onTemplates={setTemplates}
          onOpen={openOther}
          onManageReplies={(open) => {
            if (!open) return setReplies(null);
            const { create, edit, body } = open;
            setReplies({
              draft: edit
                ? { reply: edit }
                : create !== undefined || body !== undefined
                  ? { shortcut: create, body }
                  : null,
            });
          }}
        />
      </section>
      {panel &&
        (wide ? (
          <aside
            id={panelId}
            aria-label="Dados do contato"
            className="flex min-h-0 w-[300px] shrink-0 flex-col border-l border-border 2xl:w-[340px]"
          >
            <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-2">
              <IconButton
                label="Fechar dados do contato"
                variant="ghost"
                className="no-fill rounded-full!"
                onClick={() => {
                  setPanel(false);
                  opener.current?.focus();
                }}
              >
                <Icon name="times" />
              </IconButton>
              <h2 className="m-0 min-w-0 flex-1 truncate text-sm font-medium">Dados do contato</h2>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">{contactPanel}</div>
          </aside>
        ) : (
          <Modal
            open
            placement="drawer"
            size="narrow"
            unpadded
            onClose={() => setPanel(false)}
            title="Dados do contato"
          >
            {contactPanel}
          </Modal>
        ))}
      {replies && <QuickRepliesPanel initial={replies.draft} onClose={() => setReplies(null)} />}
    </>
  );
}
