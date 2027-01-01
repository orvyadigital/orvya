import { backTarget } from '@/components/NavigationBack';
import { CRM_PAGES } from '@/modules/crm/pages';
import type { TrailStep } from './ShellFrame';

/** Começo da trilha: a página do menu, pelo começo do endereço. */
const SECTIONS: Record<string, string> = {
  workspace: 'Início',
  'primeiros-passos': 'Primeiros passos',
  captain: 'Orvya IA',
  calendar: 'Calendário',
  crm: 'Kanban',
  contacts: 'Contatos',
  matters: 'Processos',
  consultations: 'Atendimentos',
  financial: 'Financeiro',
  billing: 'Financeiro',
  charges: 'Cobranças',
  odsign: 'Assinatura digital',
  calculos: 'Cálculos',
  documents: 'Documentos',
  publications: 'Publicações',
  reports: 'Relatórios',
  dashboards: 'Relatórios',
  config: 'Configurações',
  admin: 'Configurações',
  profile: 'Configurações',
  integrations: 'Configurações',
  workflows: 'Configurações',
  plan: 'Plano de uso',
  support: 'Suporte',
  alerts: 'Notificações',
  search: 'Pesquisa',
  trash: 'Lixeira',
  'lawsuit-search': 'Monitor de buscas',
};

/** Páginas com endereço próprio. */
const PAGES: Record<string, string> = {
  'workspace/lists': 'Gerenciar listas',
  'contacts/new': 'Adicionar contato',
  'contacts/merge': 'Mesclar contatos',
  'contacts/duplicates': 'Contatos duplicados',
  'matters/new': 'Adicionar processo',
  'matters/history': 'Histórico',
  'documents/new': 'Novo documento',
  'documents/generate': 'Gerar documento',
  'documents/templates': 'Modelos de documento',
  'publications/settings': 'Configurações',
  'lawsuit-search/new': 'Nova busca',
  'odsign/new': 'Novo envelope',
  'odsign/settings': 'Configurações',
  'calculos/novo': 'Novo cálculo',
  'calculos/meus': 'Meus cálculos',
  'calculos/atualizacao': 'Atualização judicial',
  'calculos/rgps': 'Previdenciário',
  'plan/checkout': 'Contratação',
  'workflows/new': 'Novo workflow',
  integrations: 'Integrações',
  profile: 'Meu perfil',
  workflows: 'Workflows',
  ...Object.fromEntries(CRM_PAGES.map(({ slug, title }) => [`crm/${slug}`, title])),
};

/** Um registro aberto, pelo nome no singular: o dele está no título da página. */
const RECORDS: Record<string, string> = {
  contacts: 'Contato',
  matters: 'Processo',
  consultations: 'Atendimento',
  publications: 'Publicação',
  calculos: 'Cálculo',
  documents: 'Documento',
  odsign: 'Envelope',
  workflows: 'Workflow',
};

/** Começo que não abre em `/app/{seção}`. */
const ROOTS: Record<string, string> = {
  billing: '/app/financial',
  dashboards: '/app/reports',
  admin: '/app/config',
  profile: '/app/config',
  integrations: '/app/config',
  workflows: '/app/config',
  'lawsuit-search': '/app/lawsuit-search/results',
};

/** Trilha do cabeçalho do app: a página do menu, a de cima e a aberta. */
export function appTrail(pathname: string): TrailStep[] {
  const parts = pathname
    .replace(/^\/app\/?/, '')
    .split('/')
    .filter(Boolean);
  const [section = 'workspace', id] = parts;
  // A Caixa de entrada é do menu, e não do Kanban.
  if (section === 'crm' && id === 'conversas')
    return [{ to: '/app/crm/conversas', label: 'Caixa de entrada' }];
  const steps: TrailStep[] = [
    { to: ROOTS[section] ?? `/app/${section}`, label: SECTIONS[section] ?? SECTIONS.workspace },
  ];
  const add = (to: string, label: string | undefined) => {
    if (label && !steps.some((step) => step.label === label)) steps.push({ to, label });
  };
  add(`/app/${section}`, PAGES[section]);
  const above = backTarget(pathname);
  // A volta que não é da própria seção (o padrão é o Início) não entra na trilha.
  if (above?.to.startsWith(`/app/${section}`)) add(above.to, above.label);
  if (id) add(pathname, PAGES[`${section}/${id}`] ?? RECORDS[section]);
  return steps;
}
