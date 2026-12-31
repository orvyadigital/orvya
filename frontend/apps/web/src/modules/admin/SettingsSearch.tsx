import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SearchBox, type TabSection } from '@orvya/ui';
import { cn } from '@orvya/ui/lib/utils';
import { tabHref, type AdminTabItem, type AdminTabKey } from './adminTabs';

/** O que há dentro de cada página: a pesquisa leva direto à seção (`#id` do SettingsSection). */
const SETTINGS: { tab: AdminTabKey; label: string; to: string; words?: string }[] = [
  { tab: 'profile', label: 'Nome e foto', to: '/app/profile/identification#perfil', words: 'avatar imagem' },
  {
    tab: 'profile',
    label: 'E-mail, celular e senha',
    to: '/app/profile/identification#acesso',
    words: 'telefone segurança acesso login',
  },
  {
    tab: 'profile',
    label: 'Conta Google e ID Apple',
    to: '/app/profile/identification#acesso',
    words: 'entrar login conectar segurança',
  },
  {
    tab: 'profile',
    label: 'Medição de anúncios',
    to: '/app/profile/identification#anuncios',
    words: 'privacidade dados',
  },
  { tab: 'profile', label: 'Fuso horário', to: '/app/profile/calendar#fuso', words: 'hora região' },
  {
    tab: 'profile',
    label: 'Google Agenda, Apple Calendar e Outlook',
    to: '/app/profile/calendar#calendarios',
    words: 'calendário sincronizar link ical',
  },
  {
    tab: 'notifications',
    label: 'Avisos por e-mail e na área de notificações',
    to: '/app/profile/notifications',
    words: 'alertas andamentos publicações tarefas financeiro resumo diário frequência',
  },
  {
    tab: 'office',
    label: 'Logotipo e dados do escritório',
    to: '/app/config/office#dados',
    words: 'cnpj cpf endereço telefone oab ccm site área de atuação',
  },
  {
    tab: 'office',
    label: 'Prazos no fim do ano',
    to: '/app/config/office#dados',
    words: 'recesso suspensão',
  },
  {
    tab: 'office',
    label: 'Limpar os dados da conta',
    to: '/app/config/office#perigo',
    words: 'zona de perigo excluir apagar financeiro',
  },
  {
    tab: 'plan',
    label: 'Assinatura, faturas e forma de pagamento',
    to: '/app/plan',
    words: 'cartão boleto pix cobrança',
  },
];

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

interface Found {
  key: string;
  label: ReactNode;
  /** Onde a configuração fica (página ou grupo). */
  place: string;
  to: string;
  text: string;
}

const LIMIT = 8;

/** Páginas, seções delas e configurações conhecidas, só do que a pessoa acessa. */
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
        ...SETTINGS.filter((setting) => setting.tab === item.key).map((setting) => ({
          key: `${item.key}#${setting.label}`,
          label: setting.label,
          place: item.label,
          to: setting.to,
          text: `${setting.label} ${item.label} ${setting.words ?? ''}`,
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
  className,
  bodyClassName,
  children,
}: {
  items: AdminTabItem[];
  className?: string;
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
        className={cn('w-full shrink-0', className)}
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
          <ul aria-label="Configurações encontradas" className="m-0 flex list-none flex-col gap-px p-0.5">
            {found.map((entry) => (
              <li key={entry.key}>
                <Link
                  to={entry.to}
                  onClick={() => setTerm('')}
                  className="block rounded-lg px-3 py-1.5 text-sidebar-foreground no-underline outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                >
                  <span className="block text-sm">{entry.label}</span>
                  <span className="block text-xs text-muted-foreground">{entry.place}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="m-0 px-3 py-2 text-sm text-muted-foreground">
            Nenhuma configuração encontrada.
          </p>
        )}
      </div>
    </>
  );
}
