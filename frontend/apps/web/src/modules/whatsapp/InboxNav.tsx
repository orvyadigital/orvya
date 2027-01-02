import type { ReactNode, Ref } from 'react';
import { useNavigate } from 'react-router-dom';
import { Counter, Dropdown, Icon, IconButton } from '@orvya/ui';
import type { IconName } from '@orvya/ui/icons';
import { sidebarNavigationItemClass } from '@orvya/ui/shadcn/sidebar';
import { usePerms } from '@/lib/auth';
import { useStoredFlag } from '@/lib/storedFlag';
import { TagDot } from '@/modules/tags/TagChips';
import type { Summary } from './api';
import { NameAvatar } from './ContactAvatar';
import { BOXES, view, type InboxBox, type ListState } from './inbox';

/** O item do menu lateral do app (app-rhea.css). */
const BOX = `${sidebarNavigationItemClass} min-w-0 shrink-0 cursor-pointer`;

const ICON: Record<InboxBox, IconName | null> = {
  MINE: 'user',
  MENTIONS: null,
  CREATED: 'edit',
  ALL: 'comments',
  UNASSIGNED: 'user-slash',
  UNREAD: 'envelope',
  FAVORITES: 'star',
  PRIORITY: 'flag',
  GROUPS: 'users',
};

/** Painel das caixas: as da pessoa, as do escritório e, recolhíveis, as equipes, as pessoas, as etiquetas e os números. */
export function InboxNav({
  summary,
  state,
  onGo,
  onSearch,
  onNew,
  addRef,
  menuRef,
  onNotifications,
  onReplies,
  onClose,
}: {
  summary: Summary;
  state: ListState;
  onGo: (patch: Partial<ListState>) => void;
  onSearch: () => void;
  onNew?: () => void;
  addRef: Ref<HTMLButtonElement>;
  menuRef: Ref<HTMLButtonElement>;
  onNotifications: () => void;
  onReplies: () => void;
  /** Na gaveta. Ao lado da lista, quem recolhe as caixas é o botão do cabeçalho dela. */
  onClose?: () => void;
}) {
  const navigate = useNavigate();
  const admin = usePerms().can('admin.access');
  const other = state.tagId || state.assignedToId || state.teamId || state.connectionId;
  const numbers = summary.connections.length > 1 ? summary.connections : [];
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="wa-bar">
        <h1 className="wa-title wa-title-boxes">Caixa de entrada</h1>
        {onNew && (
          <IconButton
            ref={addRef}
            label="Nova conversa"
            variant="ghost"
            className="no-fill wa-tool"
            onClick={onNew}
          >
            <Icon name="plus" />
          </IconButton>
        )}
        {onClose && (
          <IconButton label="Fechar as caixas" variant="ghost" className="no-fill wa-tool" onClick={onClose}>
            <Icon name="times" />
          </IconButton>
        )}
      </header>
      <nav aria-label="Caixas" className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-2">
        <button type="button" className={BOX} onClick={onSearch}>
          <Icon name="search" aria-hidden />
          <span className="min-w-0 flex-1 truncate">Pesquisar</span>
        </button>
        {BOXES.filter((b) => b.value !== 'GROUPS' || summary.groups).map((b) => (
          <BoxItem
            key={b.value}
            label={b.label}
            icon={
              ICON[b.value] ? (
                <Icon name={ICON[b.value]!} aria-hidden />
              ) : (
                <span aria-hidden className="wa-at">
                  @
                </span>
              )
            }
            count={summary.boxes?.[b.value]}
            current={!other && state.box === b.value}
            onClick={() => onGo(view({ box: b.value }))}
          />
        ))}
        <Section id="teams" title="Equipes" hidden={!summary.teams?.length}>
          {summary.teams?.map((t) => (
            <BoxItem
              key={t.id}
              label={t.name}
              icon={<Icon name="users" aria-hidden />}
              count={t.open}
              current={state.teamId === t.id}
              onClick={() => onGo(view({ teamId: t.id }))}
            />
          ))}
        </Section>
        <Section id="people" title="Pessoas" hidden={(summary.people?.length ?? 0) < 2}>
          {summary.people?.map((p) => (
            <BoxItem
              key={p.id}
              label={p.name}
              icon={<NameAvatar name={p.name} size="mini" />}
              count={p.open}
              current={state.assignedToId === p.id}
              onClick={() => onGo(view({ assignedToId: p.id }))}
            />
          ))}
        </Section>
        {/* As etiquetas são as do escritório, e aqui aparecem as que têm alguma conversa. */}
        <Section id="tags" title="Etiquetas" hidden={!summary.lists?.length}>
          {summary.lists?.map((t) => (
            <BoxItem
              key={t.id}
              label={t.name}
              icon={<TagDot color={t.color} />}
              current={state.tagId === t.id}
              onClick={() => onGo(view({ tagId: t.id }))}
            />
          ))}
        </Section>
        <Section id="numbers" title="Números" hidden={!numbers.length}>
          {numbers.map((n) => (
            <BoxItem
              key={n.id}
              label={n.name}
              icon={<Icon name="mobile" aria-hidden />}
              current={state.connectionId === n.id}
              onClick={() => onGo(view({ connectionId: n.id }))}
            />
          ))}
        </Section>
      </nav>
      <footer className="shrink-0 p-2">
        <Dropdown
          trigger={(p) => (
            <button
              {...p}
              ref={(node) => {
                p.ref.current = node;
                if (typeof menuRef === 'function') menuRef(node);
                else if (menuRef) menuRef.current = node;
              }}
              type="button"
              className={BOX}
            >
              <Icon name="cog" aria-hidden />
              <span className="min-w-0 flex-1 truncate">Gerenciar</span>
            </button>
          )}
          items={[
            { label: 'Notificações', icon: <Icon name="bell" />, onClick: onNotifications },
            { label: 'Respostas rápidas', icon: <Icon name="bolt" />, onClick: onReplies },
            {
              label: 'Etiquetas',
              icon: <Icon name="tag" />,
              hidden: !admin,
              onClick: () => navigate('/app/config/tags'),
            },
            {
              label: 'Números de WhatsApp',
              icon: <Icon name="mobile" />,
              hidden: !admin,
              onClick: () => navigate('/app/integrations/whatsapp'),
            },
          ]}
        />
      </footer>
    </div>
  );
}

function BoxItem({
  label,
  icon,
  count,
  current,
  onClick,
}: {
  label: string;
  icon: ReactNode;
  count?: number;
  current: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className={BOX} aria-current={current || undefined} onClick={onClick}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!!count && <Counter value={count} className="shrink-0" />}
    </button>
  );
}

/** Recolhida ou aberta, lembrada neste navegador. */
function Section({
  id,
  title,
  hidden,
  children,
}: {
  id: string;
  title: string;
  hidden: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useStoredFlag(`orvya.whatsapp.section.${id}`, id === 'teams' || id === 'tags');
  const listId = `wa-section-${id}`;
  if (hidden) return null;
  return (
    <section aria-label={title} className="shrink-0 pt-3">
      <button
        type="button"
        className="sidebar-nav-label w-full cursor-pointer justify-between"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
      >
        {title}
        <Icon name={open ? 'angle-down' : 'angle-right'} className="size-4" aria-hidden />
      </button>
      <div id={listId} hidden={!open} className={open ? 'flex flex-col gap-0.5' : undefined}>
        {children}
      </div>
    </section>
  );
}
