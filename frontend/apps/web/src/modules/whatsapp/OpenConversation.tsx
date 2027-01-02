import { useEffect, useId, useRef, useState } from 'react';
import {
  Badge,
  Banner,
  Button,
  Dropdown,
  EmptyState,
  Icon,
  IconButton,
  Modal,
  Skeleton,
  Tooltip,
  useToast,
  type MenuItem,
} from '@orvya/ui';
import { useQuickAdd } from '@/app/quickAdd';
import { ErrorCard } from '@/components/ErrorCard';
import { api, ApiError } from '@/lib/api';
import { usePerms } from '@/lib/auth';
import { saveBlob } from '@/lib/saveBlob';
import { useStoredFlag } from '@/lib/storedFlag';
import { useIaName } from '@/modules/captain/brand';
import { matterOf, useConversation, type Message, type MessagesPage, type Summary } from './api';
import { DetailsPanel } from './DetailsPanel';
import { MEDIA_LABEL } from './format';
import { useInboxCommands } from './InboxCommands';
import { QuickRepliesPanel, type ReplyDraft } from './QuickRepliesPanel';
import { snoozeTime } from './snooze';
import { Thread, type WriteMode } from './Thread';
import { transcriptOf } from './timeline';
import { useConversationActions } from './useConversationActions';

/** Páginas de mensagens numa exportação: o bastante para anos de conversa, sem prender o navegador. */
const EXPORT_PAGES = 200;

/** `gap`: o aviso de que as mensagens mais antigas ficaram de fora. */
async function allMessages(id: string): Promise<{ messages: Message[]; gap?: string }> {
  const messages: Message[] = [];
  let before: string | undefined;
  for (let n = 0; n < EXPORT_PAGES; n++) {
    const page = await api.get<MessagesPage>(`/whatsapp/conversations/${id}/messages`, { before });
    messages.unshift(...page.items);
    before = page.items[0]?.id;
    if (!page.hasMore || !before) return { messages };
  }
  const count = messages.length.toLocaleString('pt-BR');
  return { messages, gap: `Só as ${count} mensagens mais recentes: as anteriores ficaram de fora.` };
}

const exported = (m: Message) =>
  m.revoked
    ? 'Mensagem apagada'
    : [m.media && `[${m.media.name ?? MEDIA_LABEL[m.type] ?? 'Arquivo'}]`, m.body ?? m.transcript]
        .filter(Boolean)
        .join(' ');

/** A conversa aberta: o cabeçalho com as ações, as mensagens e, ao lado ou em gaveta, os detalhes. */
export function OpenConversation({
  id,
  summary,
  detailsFit,
  over,
  back,
  openOther,
}: {
  id: string;
  summary: Summary;
  /** Cabem os detalhes ao lado da conversa. */
  detailsFit: boolean;
  /** Por cima da tabela: o voltar fica à vista também no computador. */
  over: boolean;
  back: () => void;
  openOther: (id: string) => void;
}) {
  const ia = useIaName();
  const perms = usePerms();
  const toast = useToast();
  const quickAdd = useQuickAdd();
  const detail = useConversation(id);
  const commands = useInboxCommands();
  const actions = useConversationActions(summary, back);
  const [pinnedOpen, setPinnedOpen] = useStoredFlag('orvya.whatsapp.details', true);
  const [drawer, setDrawer] = useState(false);
  const [records, setRecords] = useStoredFlag('orvya.whatsapp.records', false);
  const [mode, setMode] = useState<WriteMode>('reply');
  const panelId = useId();
  const section = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [templates, setTemplates] = useState(false);
  const [replies, setReplies] = useState<{ draft: ReplyDraft | null } | null>(null);
  const [exporting, setExporting] = useState(false);
  const c = detail.data;
  const connection = summary.connections.find((x) => x.id === c?.connectionId);
  // O número saiu da lista (caixa excluída ou acesso retirado): confere de novo, e a conversa aberta deixa a tela.
  const orphan = !!c && !connection;
  const { refetch } = detail;
  useEffect(() => {
    if (orphan) void refetch();
  }, [orphan, refetch]);

  const shown = detailsFit ? pinnedOpen : drawer;
  const showDetails = (open: boolean) => (detailsFit ? setPinnedOpen(open) : setDrawer(open));
  const write = (next: WriteMode) => {
    setMode(next);
    requestAnimationFrame(() =>
      section.current
        ?.querySelector<HTMLElement>('.wa-write:not([hidden]) [contenteditable="true"]')
        ?.focus(),
    );
  };
  // Os comandos e os atalhos agem sobre a conversa da tela.
  useEffect(() => {
    commands.opened.current = c
      ? {
          conversation: c,
          reply: () => write('reply'),
          note: () => write('note'),
          lists: () => actions.editLists(c),
          details: () => showDetails(!shown),
          records: () => setRecords(!records),
        }
      : null;
  });
  const { opened } = commands;
  useEffect(
    () => () => {
      opened.current = null;
    },
    [opened],
  );

  const refusal = detail.error instanceof ApiError ? detail.error.status : null;
  // Falha passageira com a conversa já na tela: ela fica, com o que a pessoa escreve, anexa ou grava.
  if (detail.isError && (!c || refusal === 403 || refusal === 404))
    return (
      <div className="wa-panel wa-thread p-6">
        {refusal === 404 ? (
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
      <div className="wa-panel wa-thread p-6">
        <Skeleton count={6} height={48} />
      </div>
    );
  const canEdit = !perms.readOnly && perms.can('records.create');
  const closed = c.status === 'CLOSED';
  const panelTitle = c.isGroup ? 'Dados do grupo' : 'Dados do contato';
  const exportText = async () => {
    setExporting(true);
    try {
      await toast.promise(
        async () => {
          const { messages, gap } = await allMessages(id);
          const text = transcriptOf(c.name, messages, exported, gap);
          saveBlob(new Blob([text], { type: 'text/plain;charset=utf-8' }), `Conversa com ${c.name}.txt`);
          return gap;
        },
        {
          loading: 'Exportando a conversa…',
          success: (gap) =>
            gap
              ? { tone: 'warning', message: 'O arquivo não traz a conversa inteira.', description: gap }
              : 'Conversa exportada.',
        },
      );
    } catch {
      /* O aviso já mostra o erro. */
    } finally {
      setExporting(false);
    }
  };
  const menu: MenuItem[] = [
    {
      label: 'Criar atividade',
      icon: <Icon name="check-square" />,
      hidden: !canEdit || !perms.canCreateActivity('TASK'),
      onClick: () =>
        quickAdd('TASK', { contactId: c.contact?.id, contactLabel: c.contact?.name, ...matterOf(c) }),
    },
    {
      label: records ? 'Esconder os registros' : 'Mostrar os registros',
      icon: <Icon name="clock" />,
      onClick: () => setRecords(!records),
    },
    {
      label: 'Exportar como texto',
      icon: <Icon name="download" />,
      disabled: exporting,
      onClick: () => void exportText(),
    },
    { separator: true },
    ...actions.items(c, true),
  ];
  const panel = (
    <DetailsPanel
      conversation={c}
      summary={summary}
      title={panelTitle}
      onOpen={openOther}
      onClose={() => {
        showDetails(false);
        opener.current?.focus();
      }}
    />
  );
  return (
    <>
      <section ref={section} aria-label={`Conversa com ${c.name}`} className="wa-panel wa-thread">
        <header className="wa-bar">
          <IconButton
            label={over ? 'Fechar a conversa aberta' : 'Voltar para a lista'}
            variant="ghost"
            className={over ? 'no-fill wa-tool' : 'no-fill wa-tool lg:hidden'}
            onClick={back}
          >
            <Icon name={over ? 'times' : 'arrow-left'} />
          </IconButton>
          {/* O botão é o nome, e a área de clique dele cobre a linha de baixo. O nome tem a medida do título da Intercom. */}
          <div className="relative flex min-w-0 flex-1 items-center px-1 py-0.5">
            <div className="min-w-0 flex-1">
              <h2 className="m-0 flex min-w-0 items-center gap-1.5 text-xl leading-6 font-semibold">
                <Tooltip content={panelTitle}>
                  <button
                    ref={opener}
                    type="button"
                    aria-expanded={shown}
                    aria-controls={shown && detailsFit ? panelId : undefined}
                    onClick={() => showDetails(!shown)}
                    className="no-fill min-w-0 cursor-pointer truncate bg-transparent p-0 text-left font-semibold outline-none after:absolute after:inset-0 after:rounded-control-md focus-visible:after:ring-2 focus-visible:after:ring-ring"
                  >
                    {c.name}
                  </button>
                </Tooltip>
                {c.priority && (
                  <span className="flex shrink-0 text-muted-foreground">
                    <Icon name="flag" className="size-4!" aria-hidden />
                    <span className="sr-only">Prioridade</span>
                  </span>
                )}
              </h2>
              <p className="m-0 truncate text-xs text-muted-foreground">
                {[
                  c.group?.members,
                  c.phone !== c.name && c.phone,
                  summary.connections.length > 1 && connection?.name,
                  c.assignedTo?.name,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
          {closed && (
            <Badge status tone="neutral">
              Fechada
            </Badge>
          )}
          <Dropdown
            align="end"
            trigger={(p) => (
              <IconButton {...p} label="Mais ações" variant="ghost" className="no-fill wa-tool">
                <Icon name="ellipsis-h" />
              </IconButton>
            )}
            items={menu}
          />
          {canEdit && !closed && (
            <IconButton
              label={c.snoozedUntil ? 'Trazer de volta agora' : 'Adiar'}
              variant="ghost"
              className="no-fill wa-tool"
              aria-pressed={!!c.snoozedUntil}
              disabled={commands.changing}
              onClick={() =>
                c.snoozedUntil ? commands.change([c], { snoozedUntil: null }) : commands.snooze([c])
              }
            >
              <Icon name="moon" />
            </IconButton>
          )}
          {canEdit && (
            <IconButton
              label={closed ? 'Reabrir' : 'Fechar'}
              variant="default"
              className="wa-tool wa-primary"
              disabled={commands.changing}
              onClick={() => commands.change([c], { status: closed ? 'OPEN' : 'CLOSED' })}
            >
              <Icon name={closed ? 'inbox' : 'archive'} />
            </IconButton>
          )}
          {!shown && (
            <IconButton
              label={panelTitle}
              variant="ghost"
              className="no-fill wa-tool"
              onClick={() => showDetails(true)}
            >
              <Icon name="preview-panel" />
            </IconButton>
          )}
        </header>
        {c.snoozedUntil && (
          <p role="status" className="wa-snoozed">
            <Icon name="moon" aria-hidden /> Adiada para {snoozeTime(c.snoozedUntil)}
          </p>
        )}
        {c.handoffReason && (
          <Banner tone="warning" className="m-3 mb-0" title={`O ${ia} passou esta conversa para a equipe`}>
            {c.handoffReason}
          </Banner>
        )}
        <Thread
          conversation={c}
          summary={summary}
          templates={templates}
          onTemplates={setTemplates}
          mode={mode}
          onMode={write}
          records={records}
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
      {shown &&
        (detailsFit ? (
          <aside id={panelId} aria-label={panelTitle} className="wa-panel wa-details">
            {panel}
          </aside>
        ) : (
          <Modal
            open
            placement="drawer"
            size="narrow"
            headless
            unpadded
            className="wa-dialog wa-drawer"
            onClose={() => setDrawer(false)}
            title={panelTitle}
          >
            <div className="flex h-full min-h-0 flex-col">{panel}</div>
          </Modal>
        ))}
      {replies && <QuickRepliesPanel initial={replies.draft} onClose={() => setReplies(null)} />}
      {actions.dialog}
    </>
  );
}
