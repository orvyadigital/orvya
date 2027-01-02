import { useId } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@orvya/ui/lib/utils';
import { SettingsSearch } from './SettingsSearch';
import { useSettingsGroups, type SettingsGroup, type SettingsTone } from './adminTabs';

const TONES: Record<SettingsTone, string> = {
  primary: 'bg-primary-soft text-primary-soft-foreground',
  success: 'bg-success-soft text-success-soft-foreground',
  warning: 'bg-warning-soft text-warning-soft-foreground',
  neutral: 'bg-muted text-foreground',
};

/** Início das Configurações (02/01/2027, pedido do dono, como na Intercom): a pesquisa e um cartão por página, nos grupos do menu. */
export default function SettingsHome() {
  const groups = useSettingsGroups();
  return (
    <div className="@container/settings flex flex-col gap-8">
      <SettingsSearch groups={groups}>
        {groups.map((group) => (
          <Group key={group.key} group={group} />
        ))}
      </SettingsSearch>
    </div>
  );
}

function Group({ group }: { group: SettingsGroup }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <h2 id={titleId} className="m-0 mb-4 text-base leading-6 font-semibold text-foreground">
        {group.label}
      </h2>
      <ul className="m-0 grid list-none gap-4 p-0 @lg/settings:grid-cols-2 @3xl/settings:grid-cols-3 @6xl/settings:grid-cols-4">
        {group.items.map((item) => (
          <li key={item.key} className="min-w-0">
            <Link
              to={item.to}
              className="flex h-full items-start gap-3 rounded-xl border border-border p-4 text-foreground no-underline outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                aria-hidden
                className={cn(
                  'grid size-10 shrink-0 place-items-center rounded-xl [&_:is(svg,[data-symbol])]:size-4',
                  TONES[group.tone],
                )}
              >
                {item.icon}
              </span>
              <span className="min-w-0">
                <span className="block text-sm leading-5 font-medium">{item.label}</span>
                <span className="mt-0.5 block text-[13px] leading-[18px] text-muted-foreground">
                  {item.description}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
