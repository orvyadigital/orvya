import { useState } from 'react';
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
} from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { ErrorCard } from '@/components/ErrorCard';
import { ApiError } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { useMediaQuery } from '@/modules/matters/useMediaQuery';
import NotFoundPage from '@/pages/NotFoundPage';
import { useConversation, useWhatsAppEnabled, useWhatsAppSummary, type Box, type Summary } from './api';
import { ContactPanel, useUpdateConversation } from './ContactPanel';
import { BOXES, ConversationList, type ListState } from './ConversationList';
import { canStart, NewConversationModal } from './NewConversationModal';
import { QuickRepliesPanel, type ReplyDraft } from './QuickRepliesPanel';
import { TemplateModal } from './TemplateModal';
import { Thread } from './Thread';

const WIDE = '(min-width: 1280px)';

/** CRM › Conversas: a lista à esquerda, a conversa no meio e quem está do outro lado à direita. */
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
  const box = BOXES.find((b) => b.value === params.get('caixa'))?.value ?? 'ALL';
  const state: ListState = {
    box: box as Box,
    q: params.get('q') ?? '',
    connectionId: params.get('numero') ?? '',
  };
  const onState = (patch: Partial<ListState>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        const names = { box: 'caixa', q: 'q', connectionId: 'numero' } as const;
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
      className="captain-chat flex h-[calc(100dvh-var(--shell-header-h)-var(--shell-top-offset))] min-h-[480px] min-w-0 bg-background"
    >
      <aside
        aria-label="Lista de conversas"
        className={cn(
          'flex min-h-0 w-full shrink-0 flex-col border-border lg:w-80 lg:border-r',
          id && 'max-lg:hidden',
        )}
      >
        <div className="flex min-h-14 items-center gap-1 px-3">
          <h1 className="m-0 min-w-0 flex-1 truncate font-heading text-lg">Conversas</h1>
          {canCreate && (
            <IconButton
              label="Nova conversa"
              variant="ghost"
              size="icon-sm"
              onClick={() => setStarting(true)}
            >
              <Icon name="pen-to-square" />
            </IconButton>
          )}
          {perms.can('admin.access') && (
            <IconButton
              label="Números de WhatsApp"
              variant="ghost"
              size="icon-sm"
              onClick={() => navigate('/app/integrations/whatsapp')}
            >
              <Icon name="cog" />
            </IconButton>
          )}
        </div>
        <ConversationList summary={summary} state={state} onState={onState} current={id} linkTo={linkTo} />
      </aside>
      {id ? (
        <OpenConversation
          key={id}
          id={id}
          summary={summary}
          back={() => navigate(`/app/crm/conversas${search}`)}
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

function OpenConversation({ id, summary, back }: { id: string; summary: Summary; back: () => void }) {
  const perms = usePerms();
  const detail = useConversation(id);
  const update = useUpdateConversation(id);
  const wide = useMediaQuery(WIDE);
  const [panel, setPanel] = useState<boolean | null>(null);
  const [template, setTemplate] = useState(false);
  const [replies, setReplies] = useState<{ draft: ReplyDraft | null } | null>(null);
  const c = detail.data;
  // Na tela larga o painel começa aberto; na estreita, abre por cima quando a pessoa pede.
  const showPanel = panel ?? wide;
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
          <div className="min-w-0 flex-1">
            <h2 className="m-0 truncate text-sm font-semibold">{c.name}</h2>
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
          {c.status === 'CLOSED' && <Badge tone="neutral">Concluída</Badge>}
          {canEdit && (
            <Button
              size="sm"
              variant="outline"
              loading={update.isPending}
              onClick={() => update.mutate({ status: c.status === 'OPEN' ? 'CLOSED' : 'OPEN' })}
            >
              {c.status === 'OPEN' ? 'Concluir' : 'Reabrir'}
            </Button>
          )}
          <IconButton
            label={showPanel ? 'Fechar dados do contato' : 'Dados do contato'}
            aria-pressed={showPanel}
            variant="ghost"
            size="icon-sm"
            onClick={() => setPanel(!showPanel)}
          >
            <Icon name="user" />
          </IconButton>
          {canEdit && (
            <Dropdown
              align="end"
              trigger={(p) => (
                <IconButton {...p} label="Mais opções" variant="ghost" size="icon-sm">
                  <Icon name="ellipsis-v" />
                </IconButton>
              )}
              items={[
                {
                  label: 'Enviar modelo',
                  icon: <Icon name="file-alt" />,
                  disabled: !connection || !canStart(connection),
                  onClick: () => setTemplate(true),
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
          onTemplate={() => setTemplate(true)}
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
      {showPanel &&
        (wide ? (
          <aside
            aria-label="Dados do contato"
            className="w-80 shrink-0 overflow-y-auto border-l border-border"
          >
            {contactPanel}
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
      {template && <TemplateModal conversation={c} onClose={() => setTemplate(false)} />}
      {replies && <QuickRepliesPanel initial={replies.draft} onClose={() => setReplies(null)} />}
    </>
  );
}
