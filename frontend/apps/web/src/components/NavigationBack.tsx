import { useLocation } from 'react-router-dom';
import { BackLink } from '@orvya/ui';
import { CRM_PAGES } from '@/modules/crm/pages';

type Target = { to: string; label: string };

const SECTIONS: Record<string, string> = {
  workspace: 'Início',
  crm: 'Kanban',
  contacts: 'Contatos',
  consultations: 'Atendimentos',
  matters: 'Processos',
  publications: 'Publicações',
  calculos: 'Cálculos',
  documents: 'Documentos',
  odsign: 'Assinatura digital',
};
/** Páginas de segundo nível sem a volta: abertas direto pelo menu ou, na de contratar o plano, com a volta própria. */
const WITHOUT_BACK = new Set([
  'documents/templates',
  'publications/settings',
  'lawsuit-search/results',
  'plan/checkout',
  ...CRM_PAGES.map(({ slug }) => `crm/${slug}`),
]);
/** Seções com abas no topo: a aba marcada já diz onde a pessoa está. */
const TABBED_SECTIONS = new Set(['financial', 'dashboards']);

/** Tela de cima na estrutura do app, e não a visitada antes; `null` onde não há para onde voltar. */
function backTarget(pathname: string): Target | null {
  const parts = pathname
    .replace(/^\/app\/?/, '')
    .split('/')
    .filter(Boolean);
  const [section, id, page] = parts;
  if (parts.length < 2 || WITHOUT_BACK.has(parts.join('/'))) return null;
  // O chat do Orvya IA e o do WhatsApp ocupam a tela inteira; nas Configurações, o menu lateral já mostra a página.
  if (['captain', 'config', 'integrations', 'profile', 'workflows'].includes(section)) return null;
  if (section === 'crm' && id === 'conversas') return null;
  if (section === 'financial' && id === 'accounts')
    return { to: '/app/config/finance/accounts', label: 'Contas financeiras' };
  if (TABBED_SECTIONS.has(section)) return null;
  if (section === 'matters' && page === 'values') return null;
  if (section === 'lawsuit-search') return { to: '/app/lawsuit-search/results', label: 'Monitor de buscas' };
  if (section === 'workspace' && page) return { to: '/app/workspace/lists', label: 'Gerenciar listas' };
  // Nas abas do contato, a volta é para a lista: o endereço do contato só abriria a primeira aba dele.
  if (section === 'contacts' && page === 'edit') return { to: `/app/contacts/${id}`, label: 'Contato' };
  if (section === 'calculos' && page === 'memoria') return { to: `/app/calculos/${id}`, label: 'Cálculo' };
  if (SECTIONS[section]) return { to: `/app/${section}`, label: SECTIONS[section] };
  return { to: '/app/workspace', label: SECTIONS.workspace };
}

/** Seta e nome da tela de cima, acima do título, nas páginas abertas a partir de outra (no lugar do caminho de navegação). */
export function NavigationBack() {
  const target = backTarget(useLocation().pathname);
  return target && <BackLink to={target.to} label={target.label} className="self-start" />;
}
