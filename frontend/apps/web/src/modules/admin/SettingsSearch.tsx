import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SearchBox, type TabSection } from '@orvya/ui';
import { fold } from '@orvya/shared/whatsapp';
import { tabHref, type AdminTabItem } from './adminTabs';

interface Found {
  key: string;
  label: ReactNode;
  /** Onde a configuração fica (página ou grupo). */
  place: string;
  to: string;
  text: string;
}

const LIMIT = 8;

/** Páginas, as seções delas e o que há dentro de cada uma, só do que a pessoa acessa. */
function findSettings(items: AdminTabItem[], term: string): Found[] {
  const words = fold(term).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const all = items
    .filter((item) => !item.hidden)
    .flatMap((item): Found[] => {
      const sections: TabSection[] = item.sectionMenu?.filter((section) => !section.hidden) ?? [];
      return [
        {
          key: item.key,
          label: item.label,
          place: item.groupLabel,
          to: sections.length > 1 ? sections[0].to : tabHref(item.key),
          text: `${item.label} ${item.description ?? ''}`,
        },
        ...sections.map((section) => ({
          key: `${item.key}/${section.key}`,
          label: section.label,
          place: item.label,
          to: section.to,
          text: `${section.label} ${item.label}`,
        })),
        ...(item.pages ?? []).map((page) => ({
          key: `${item.key}/${page.key}`,
          label: page.label,
          place: item.label,
          to: page.to,
          text: `${page.label} ${item.label} ${page.words ?? ''}`,
        })),
      ];
    });
  return all
    .filter((entry) => {
      const text = fold(entry.text);
      return words.every((word) => text.includes(word));
    })
    .slice(0, LIMIT);
}

/** Pesquisa de configurações: com um termo, os resultados entram no lugar do menu e levam direto à configuração. */
export function SettingsSearch({
  items,
  bodyClassName,
  children,
}: {
  items: AdminTabItem[];
  bodyClassName?: string;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const [term, setTerm] = useState('');
  const found = findSettings(items, term);
  return (
    <>
      <SearchBox
        value={term}
        onChange={setTerm}
        inputLabel="Pesquisar configurações"
        placeholder="Pesquisar configurações"
        className="w-full shrink-0"
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !found.length) return;
          event.preventDefault();
          setTerm('');
          navigate(found[0].to);
        }}
      />
      <div className={bodyClassName}>
        {!term.trim() ? (
          children
        ) : found.length ? (
          <ul aria-label="Configurações encontradas" className="m-0 flex list-none flex-col gap-0.5 p-0">
            {found.map((entry) => (
              <li key={entry.key}>
                <Link
                  to={entry.to}
                  onClick={() => setTerm('')}
                  className="block rounded-(--rhea-radius) px-2.5 py-1.5 text-sidebar-foreground no-underline outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                >
                  <span className="block text-sm font-medium">{entry.label}</span>
                  <span className="block text-xs text-muted-foreground">{entry.place}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="m-0 px-2.5 py-2 text-sm text-muted-foreground">
            Nenhuma configuração encontrada.
          </p>
        )}
      </div>
    </>
  );
}
